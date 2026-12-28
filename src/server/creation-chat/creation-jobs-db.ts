/**
 * Muejam Studio — Durable PostgreSQL Job Repository for AI Creation Chat
 *
 * Persists job state, real step progression, resume checkpoints, and atomic
 * `Voice_Studio.projects.blocks_json.aiMetadata` updates directly in PostgreSQL
 * via Hasura /v2/query (`run_sql`) using base64-encoded UTF-8 literals to prevent
 * quoting/escaping errors across arbitrary prompts and JSON payloads.
 */

import type {
  CreationAIEngine,
  CreationJobStep,
  CreationJobStepKey,
  CreationProductionJobRecord,
  CreationProductionJobStatus,
  CreationProductionJobType,
  ProjectAIMetadata,
} from '@/lib/types';
import {
  appendSessionEventBuffered,
  type CreationSessionEvent,
  type CreationSessionEventInput,
} from '@/lib/creation-chat/session-events';
import { structureTimelineData } from '@/lib/timeline-adapters';
import { hasuraPost } from '@/server/hasura-http';
import {
  readProjectBlocksWithRevision,
  mergeProjectPartialBlocksAtomic,
  materializeServerTimelineAtomic,
} from '@/server/project/project-blocks-persistence';

function getHasuraSqlConfig(): { queryUrl: string; adminSecret: string } {
  const rawUrl =
    process.env.HASURA_GRAPHQL_URL ||
    process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL ||
    'https://graphql.muejam.com/v1/graphql';
  const adminSecret = process.env.HASURA_ADMIN_SECRET || '';
  const queryUrl = rawUrl.replace(/\/v1\/graphql\/?$/, '/v2/query');
  return { queryUrl, adminSecret };
}

export function sqlUuidExpr(id: string): string {
  const safe = String(id || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safe)) {
    throw new Error(`Invalid UUID parameter: ${safe}`);
  }
  return `'${safe}'::uuid`;
}

export function sqlTextExpr(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  const b64 = Buffer.from(String(value), 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')`;
}

export function sqlJsonbExpr(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  const json = JSON.stringify(value);
  const b64 = Buffer.from(json, 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')::jsonb`;
}

export type CreationJobsSqlRunnerFn = (
  sql: string,
  readOnly?: boolean
) => Promise<{ columns: string[]; rows: any[][] }>;

let creationJobsSqlOverride: CreationJobsSqlRunnerFn | null = null;
let cachedStudioDirectorJobTypeReadyUntilMs = 0;

/**
 * Test-only hook allowing deterministic billing & concurrency tests without live Hasura calls.
 */
export function setCreationJobsSqlRunnerForTests(runner: CreationJobsSqlRunnerFn | null): void {
  creationJobsSqlOverride = runner;
  cachedStudioDirectorJobTypeReadyUntilMs = 0;
}

export function resetStudioDirectorMigrationCacheForTests(): void {
  cachedStudioDirectorJobTypeReadyUntilMs = 0;
}

export async function runSql(sql: string, readOnly = false): Promise<{ columns: string[]; rows: any[][] }> {
  if (creationJobsSqlOverride) {
    return creationJobsSqlOverride(sql, readOnly);
  }

  const { queryUrl, adminSecret } = getHasuraSqlConfig();
  if (!adminSecret) {
    throw new Error('HASURA_ADMIN_SECRET is missing on server; PostgreSQL job persistence unavailable.');
  }

  let res = await hasuraPost(
    queryUrl,
    {
      type: 'run_sql',
      args: {
        source: 'default',
        sql,
        read_only: readOnly,
      },
    },
    {
      'x-hasura-admin-secret': adminSecret,
    },
    { connectTimeoutsMs: [2000, 3500, 6000], requestTimeoutMs: 20_000 }
  );

  if (!res.ok && res.status >= 502 && res.status <= 504) {
    await new Promise((r) => setTimeout(r, 600));
    res = await hasuraPost(
      queryUrl,
      {
        type: 'run_sql',
        args: {
          source: 'default',
          sql,
          read_only: readOnly,
        },
      },
      {
        'x-hasura-admin-secret': adminSecret,
      },
      { connectTimeoutsMs: [2000, 3500, 6000], requestTimeoutMs: 20_000 }
    );
  }

  if (!res.ok) {
    throw new Error(`Hasura SQL failed (${res.status}): ${res.text.slice(0, 400)}`);
  }

  const parsed = JSON.parse(res.text);
  const result = parsed?.result;
  if (!Array.isArray(result) || result.length === 0) {
    return { columns: [], rows: [] };
  }
  const [columns, ...rows] = result;
  return { columns: columns as string[], rows };
}

function parseJsonSafe(raw: any): any {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    if (!raw.trim() || raw === 'NULL') return null;
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

function mapRowToJobRecord(columns: string[], row: any[]): CreationProductionJobRecord {
  const obj: Record<string, any> = {};
  columns.forEach((col, i) => {
    obj[col] = row[i];
  });

  const stepsParsed = parseJsonSafe(obj.steps_json);
  const inputPayload = parseJsonSafe(obj.input_payload) || {};
  const engine: CreationAIEngine =
    inputPayload?.engine === 'classic_director' ? 'classic_director' : 'creative_brain';
  return {
    id: String(obj.id),
    projectId: String(obj.project_id),
    userId: String(obj.user_id),
    jobType: obj.job_type as CreationProductionJobType,
    engine,
    status: obj.status as CreationProductionJobStatus,
    executionMode: 'server_worker',
    idempotencyKey: obj.idempotency_key || undefined,
    currentStepKey: (obj.current_step_key as CreationJobStepKey) || null,
    progressPercent: Number(obj.progress_percent ?? 0),
    steps: Array.isArray(stepsParsed) ? (stepsParsed as CreationJobStep[]) : [],
    inputPayload,
    checkpoint: parseJsonSafe(obj.checkpoint_json),
    resultSummary: parseJsonSafe(obj.result_summary),
    errorCode: obj.error_code || null,
    errorMessage: obj.error_message || null,
    workerId: obj.worker_id || null,
    workerLease: obj.worker_lease || null,
    retryCount: Number(obj.retry_count ?? 0),
    createdAt: String(obj.created_at),
    startedAt: obj.started_at || null,
    updatedAt: String(obj.updated_at),
    completedAt: obj.completed_at || null,
  };
}

const JOB_SELECT_COLUMNS = `
  id, project_id, user_id, job_type, status, execution_mode, idempotency_key,
  current_step_key, progress_percent, steps_json, input_payload, checkpoint_json,
  result_summary, error_code, error_message, worker_id, worker_lease, retry_count,
  created_at, started_at, updated_at, completed_at
`;

export const MAX_AUTO_CRASH_RECOVERIES = 2;

export async function findExistingActiveOrIdempotentCreationJob(params: {
  projectId: string;
  jobType: CreationProductionJobType;
  idempotencyKey?: string;
}): Promise<CreationProductionJobRecord | null> {
  const projUuid = sqlUuidExpr(params.projectId);
  const idemTrimmed = params.idempotencyKey?.trim();
  const idemExpr = idemTrimmed ? sqlTextExpr(idemTrimmed) : 'NULL';

  const sql = `
    SELECT ${JOB_SELECT_COLUMNS}
    FROM "Voice_Studio"."creation_production_jobs"
    WHERE project_id = ${projUuid}
      AND (
        (${idemTrimmed ? 'TRUE' : 'FALSE'} AND idempotency_key = ${idemExpr})
        OR (job_type = ${sqlTextExpr(params.jobType)} AND status IN ('queued', 'running', 'cancel_requested'))
      )
    ORDER BY
      CASE WHEN (${idemTrimmed ? 'TRUE' : 'FALSE'} AND idempotency_key = ${idemExpr}) THEN 0 ELSE 1 END,
      created_at DESC
    LIMIT 1;
  `;
  const res = await runSql(sql, true);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

export async function createOrGetIdempotentCreationJob(params: {
  id?: string;
  projectId: string;
  userId: string;
  jobType: CreationProductionJobType;
  idempotencyKey?: string;
  steps: CreationJobStep[];
  inputPayload: Record<string, any>;
  currentStepKey?: CreationJobStepKey | null;
}): Promise<{ job: CreationProductionJobRecord; deduplicated: boolean }> {
  const projUuid = sqlUuidExpr(params.projectId);
  const userUuid = sqlUuidExpr(params.userId);
  const jobIdExpr = params.id ? sqlUuidExpr(params.id) : 'uuid_generate_v4()';
  const idemTrimmed = params.idempotencyKey?.trim();
  const idemExpr = idemTrimmed ? sqlTextExpr(idemTrimmed) : 'NULL';

  const insertSql = `
    WITH lock_guard AS (
      SELECT pg_advisory_xact_lock(hashtext((${projUuid})::text)) AS locked
    ),
    existing AS (
      SELECT ${JOB_SELECT_COLUMNS}
      FROM "Voice_Studio"."creation_production_jobs", lock_guard
      WHERE project_id = ${projUuid}
        AND (
          (${idemTrimmed ? 'TRUE' : 'FALSE'} AND idempotency_key = ${idemExpr})
          OR (job_type = ${sqlTextExpr(params.jobType)} AND status IN ('queued', 'running', 'cancel_requested'))
        )
      ORDER BY
        CASE WHEN (${idemTrimmed ? 'TRUE' : 'FALSE'} AND idempotency_key = ${idemExpr}) THEN 0 ELSE 1 END,
        created_at DESC
      LIMIT 1
    ),
    inserted AS (
      INSERT INTO "Voice_Studio"."creation_production_jobs" (
        id, project_id, user_id, job_type, status, execution_mode, idempotency_key,
        current_step_key, progress_percent, steps_json, input_payload
      )
      SELECT
        ${jobIdExpr},
        ${projUuid},
        ${userUuid},
        ${sqlTextExpr(params.jobType)},
        'queued',
        'server_worker',
        ${idemExpr},
        ${sqlTextExpr(params.currentStepKey ?? null)},
        0,
        ${sqlJsonbExpr(params.steps)},
        ${sqlJsonbExpr(params.inputPayload)}
      FROM lock_guard
      WHERE NOT EXISTS (SELECT 1 FROM existing)
      ON CONFLICT (project_id, idempotency_key) WHERE idempotency_key IS NOT NULL
      DO NOTHING
      RETURNING ${JOB_SELECT_COLUMNS}
    )
    SELECT ${JOB_SELECT_COLUMNS}, FALSE AS was_deduplicated FROM inserted
    UNION ALL
    SELECT ${JOB_SELECT_COLUMNS}, TRUE AS was_deduplicated FROM existing
    LIMIT 1;
  `;

  const res = await runSql(insertSql, false);
  if (res.rows.length === 0) {
    throw new Error('Failed to create creation production job row.');
  }
  const dedupIdx = res.columns.indexOf('was_deduplicated');
  const wasDeduplicated =
    dedupIdx >= 0 &&
    (res.rows[0][dedupIdx] === 't' ||
      res.rows[0][dedupIdx] === 'true' ||
      res.rows[0][dedupIdx] === true);
  return {
    job: mapRowToJobRecord(res.columns, res.rows[0]),
    deduplicated: wasDeduplicated,
  };
}

export async function getCreationJobById(jobId: string): Promise<CreationProductionJobRecord | null> {
  const sql = `
    SELECT ${JOB_SELECT_COLUMNS}
    FROM "Voice_Studio"."creation_production_jobs"
    WHERE id = ${sqlUuidExpr(jobId)}
    LIMIT 1;
  `;
  const res = await runSql(sql, true);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

export async function listCreationJobsForProject(
  projectId: string,
  limit = 20
): Promise<CreationProductionJobRecord[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const sql = `
    SELECT ${JOB_SELECT_COLUMNS}
    FROM "Voice_Studio"."creation_production_jobs"
    WHERE project_id = ${sqlUuidExpr(projectId)}
    ORDER BY created_at DESC
    LIMIT ${safeLimit};
  `;
  try {
    const res = await runSql(sql, true);
    return res.rows.map((r) => mapRowToJobRecord(res.columns, r));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('unexpected NULL detoast result')) {
      // OrioleDB/CuminDB can throw a transient detoast error on JSONB predicates over historical rows.
      return [];
    }
    throw err;
  }
}

export async function listStudioDirectorJobsForProject(
  projectId: string,
  limit = 50
): Promise<CreationProductionJobRecord[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const sql = `
    SELECT ${JOB_SELECT_COLUMNS}
    FROM "Voice_Studio"."creation_production_jobs"
    WHERE project_id = ${sqlUuidExpr(projectId)}
      AND job_type = 'studio_director_generation'
    ORDER BY created_at DESC
    LIMIT ${safeLimit};
  `;
  try {
    const res = await runSql(sql, true);
    return res.rows.map((r) => mapRowToJobRecord(res.columns, r));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('unexpected NULL detoast result')) {
      // OrioleDB/CuminDB can throw a transient detoast error on JSONB predicates over historical rows.
      return [];
    }
    throw err;
  }
}

/**
 * Verifies that "Voice_Studio"."creation_production_jobs" exists AND has the additive
 * migration (006_add_studio_director_job_type.sql) permitting job_type = 'studio_director_generation'.
 */
export async function verifyStudioDirectorJobTypeMigrationReady(): Promise<boolean> {
  const now = Date.now();
  if (cachedStudioDirectorJobTypeReadyUntilMs > now) {
    return true;
  }

  try {
    const sql = `
      SELECT cls.oid::text AS rel_oid,
             COALESCE(string_agg(pg_get_constraintdef(c.oid), ' | '), '') AS check_defs
        FROM pg_class cls
        JOIN pg_namespace nsp ON nsp.oid = cls.relnamespace
        LEFT JOIN pg_constraint c ON c.conrelid = cls.oid AND c.contype = 'c'
       WHERE nsp.nspname = 'Voice_Studio'
         AND cls.relname = 'creation_production_jobs'
       GROUP BY cls.oid;
    `;
    const res = await runSql(sql, true);
    if (!res.rows || res.rows.length === 0) {
      return false;
    }
    const checkDefs = String(res.rows[0][1] || '');
    const allowsStudioDirector = checkDefs.includes('studio_director_generation');
    if (allowsStudioDirector) {
      cachedStudioDirectorJobTypeReadyUntilMs = now + 60_000;
    }
    return allowsStudioDirector;
  } catch {
    return false;
  }
}

export async function deleteStudioDirectorCreationJob(
  jobId: string,
  projectId: string
): Promise<'deleted' | 'not_found' | 'active_conflict'> {
  const existing = await getCreationJobById(jobId);
  if (
    !existing ||
    existing.projectId !== projectId ||
    existing.jobType !== 'studio_director_generation'
  ) {
    return 'not_found';
  }

  if (
    existing.status === 'queued' ||
    existing.status === 'running' ||
    existing.status === 'cancel_requested'
  ) {
    return 'active_conflict';
  }

  const billingStatus = existing.inputPayload?.billing?.billingStatus;
  if (billingStatus === 'reserved' || billingStatus === 'finalizing') {
    return 'active_conflict';
  }

  const sql = `
    DELETE FROM "Voice_Studio"."creation_production_jobs"
     WHERE id = ${sqlUuidExpr(jobId)}
       AND project_id = ${sqlUuidExpr(projectId)}
       AND job_type = 'studio_director_generation'
       AND status IN ('completed', 'failed', 'cancelled')
    RETURNING id;
  `;
  const res = await runSql(sql, false);
  return res.rows.length > 0 ? 'deleted' : 'not_found';
}

export async function markStudioDirectorJobAppliedToTimeline(params: {
  jobId: string;
  projectId: string;
  appliedAt: string;
  mode: 'replace' | 'append';
}): Promise<CreationProductionJobRecord | null> {
  const patchPayload = {
    appliedAt: params.appliedAt,
    appliedMode: params.mode,
  };
  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET result_summary = COALESCE(result_summary, '{}'::jsonb) || ${sqlJsonbExpr(patchPayload)},
           updated_at = NOW()
     WHERE id = ${sqlUuidExpr(params.jobId)}
       AND project_id = ${sqlUuidExpr(params.projectId)}
       AND job_type = 'studio_director_generation'
       AND status = 'completed'
    RETURNING ${JOB_SELECT_COLUMNS};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

export async function claimNextCreationJob(
  workerId: string,
  leaseSeconds = 90
): Promise<CreationProductionJobRecord | null> {
  const safeLease = Math.max(30, Math.min(600, Math.floor(leaseSeconds)));
  const sql = `
    WITH candidate AS (
      SELECT id, status
      FROM "Voice_Studio"."creation_production_jobs"
      WHERE COALESCE(checkpoint_json->>'sessionState', 'active') <> 'paused'
        AND (
          status = 'queued'
          OR (
            status = 'running'
            AND (worker_lease IS NULL OR worker_lease < NOW())
            AND retry_count < ${MAX_AUTO_CRASH_RECOVERIES}
          )
        )
      ORDER BY created_at ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    UPDATE "Voice_Studio"."creation_production_jobs" j
       SET status = 'running',
           worker_id = ${sqlTextExpr(workerId)},
           worker_lease = NOW() + (${safeLease} || ' seconds')::interval,
           retry_count = CASE WHEN candidate.status = 'running' THEN j.retry_count + 1 ELSE j.retry_count END,
           started_at = COALESCE(j.started_at, NOW()),
           updated_at = NOW()
      FROM candidate
     WHERE j.id = candidate.id
    RETURNING ${JOB_SELECT_COLUMNS.split(',').map((c) => `j.${c.trim()}`).join(', ')};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

export async function failCrashAbandonedCreationJobs(limit = 20): Promise<CreationProductionJobRecord[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const sql = `
    WITH abandoned AS (
      SELECT id
      FROM "Voice_Studio"."creation_production_jobs"
      WHERE (
        status IN ('running', 'cancel_requested')
        AND (worker_lease IS NULL OR worker_lease < NOW())
        AND retry_count >= ${MAX_AUTO_CRASH_RECOVERIES}
      )
      OR (
        status = 'cancel_requested'
        AND (worker_lease IS NULL OR worker_lease < NOW())
      )
      ORDER BY updated_at ASC
      FOR UPDATE SKIP LOCKED
      LIMIT ${safeLimit}
    )
    UPDATE "Voice_Studio"."creation_production_jobs" j
       SET status = CASE WHEN j.status = 'cancel_requested' THEN 'cancelled' ELSE 'failed' END,
           error_code = CASE WHEN j.status = 'cancel_requested' THEN 'CANCELLED' ELSE 'WORKER_CRASH_ABANDONED' END,
           error_message = CASE
             WHEN j.status = 'cancel_requested' THEN 'Cancelled after worker lease expiry.'
             ELSE 'Background worker crashed repeatedly and job was safely terminated.'
           END,
           worker_lease = NULL,
           completed_at = COALESCE(j.completed_at, NOW()),
           updated_at = NOW()
      FROM abandoned
     WHERE j.id = abandoned.id
    RETURNING ${JOB_SELECT_COLUMNS.split(',').map((c) => `j.${c.trim()}`).join(', ')};
  `;
  const res = await runSql(sql, false);
  return res.rows.map((r) => mapRowToJobRecord(res.columns, r));
}

export async function claimSpecificCreationJob(
  jobId: string,
  workerId: string,
  leaseSeconds = 90
): Promise<CreationProductionJobRecord | null> {
  const safeLease = Math.max(30, Math.min(600, Math.floor(leaseSeconds)));
  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET status = 'running',
           worker_id = ${sqlTextExpr(workerId)},
           worker_lease = NOW() + (${safeLease} || ' seconds')::interval,
           started_at = COALESCE(started_at, NOW()),
           updated_at = NOW()
     WHERE id = ${sqlUuidExpr(jobId)}
       AND COALESCE(checkpoint_json->>'sessionState', 'active') <> 'paused'
       AND (
         status = 'queued'
         OR (
           status = 'running'
           AND (worker_lease IS NULL OR worker_lease < NOW())
           AND retry_count < ${MAX_AUTO_CRASH_RECOVERIES}
         )
       )
    RETURNING ${JOB_SELECT_COLUMNS};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

export async function renewCreationJobLease(
  jobId: string,
  workerId: string,
  leaseSeconds = 90
): Promise<boolean> {
  const safeLease = Math.max(30, Math.min(600, Math.floor(leaseSeconds)));
  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET worker_lease = NOW() + (${safeLease} || ' seconds')::interval,
           updated_at = NOW()
     WHERE id = ${sqlUuidExpr(jobId)}
       AND worker_id = ${sqlTextExpr(workerId)}
       AND status IN ('running', 'cancel_requested')
    RETURNING id;
  `;
  const res = await runSql(sql, false);
  return res.rows.length > 0;
}

export async function updateCreationJobProgress(
  jobId: string,
  patch: {
    status?: CreationProductionJobStatus;
    currentStepKey?: CreationJobStepKey | null;
    progressPercent?: number;
    steps?: CreationJobStep[];
    checkpoint?: Record<string, any> | null;
    resultSummary?: Record<string, any> | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    completedAt?: string | null;
    expectedWorkerId?: string;
  }
): Promise<CreationProductionJobRecord | null> {
  const setClauses: string[] = ['updated_at = NOW()'];

  if (patch.status !== undefined) {
    setClauses.push(`status = ${sqlTextExpr(patch.status)}`);
    if (patch.status === 'completed' || patch.status === 'failed' || patch.status === 'cancelled') {
      setClauses.push('worker_lease = NULL');
    }
  }
  if (patch.currentStepKey !== undefined) {
    setClauses.push(`current_step_key = ${sqlTextExpr(patch.currentStepKey)}`);
  }
  if (patch.progressPercent !== undefined) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(patch.progressPercent) * 100) / 100));
    setClauses.push(`progress_percent = ${clamped}`);
  }
  if (patch.steps !== undefined) {
    setClauses.push(`steps_json = ${sqlJsonbExpr(patch.steps)}`);
  }
  if (patch.checkpoint !== undefined) {
    if (patch.checkpoint && !creationJobsSqlOverride) {
      setClauses.push(`checkpoint_json = COALESCE(checkpoint_json, '{}'::jsonb) || ${sqlJsonbExpr(patch.checkpoint)}`);
    } else {
      setClauses.push(`checkpoint_json = ${sqlJsonbExpr(patch.checkpoint)}`);
    }
  }
  if (patch.resultSummary !== undefined) {
    setClauses.push(`result_summary = ${sqlJsonbExpr(patch.resultSummary)}`);
  }
  if (patch.errorCode !== undefined) {
    setClauses.push(`error_code = ${sqlTextExpr(patch.errorCode)}`);
  }
  if (patch.errorMessage !== undefined) {
    setClauses.push(`error_message = ${sqlTextExpr(patch.errorMessage)}`);
  }
  if (patch.completedAt !== undefined) {
    setClauses.push(
      patch.completedAt === null ? 'completed_at = NULL' : `completed_at = ${sqlTextExpr(patch.completedAt)}::timestamptz`
    );
  }

  const whereClauses: string[] = [`id = ${sqlUuidExpr(jobId)}`];
  if (patch.expectedWorkerId) {
    whereClauses.push(`worker_id = ${sqlTextExpr(patch.expectedWorkerId)}`);
    whereClauses.push(
      patch.status === 'completed'
        ? `status = 'running'`
        : `status IN ('running', 'cancel_requested')`
    );
  } else {
    whereClauses.push(
      patch.status === 'completed'
        ? `status NOT IN ('completed', 'failed', 'cancelled', 'cancel_requested')`
        : `status NOT IN ('completed', 'failed', 'cancelled')`
    );
  }

  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET ${setClauses.join(', ')}
     WHERE ${whereClauses.join(' AND ')}
    RETURNING ${JOB_SELECT_COLUMNS};
  `;

  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

export async function updateCreationJobBillingPayload(
  jobId: string,
  billingRecord: Record<string, any>
): Promise<CreationProductionJobRecord | null> {
  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET input_payload = jsonb_set(
             COALESCE(input_payload, '{}'::jsonb),
             '{billing}',
             ${sqlJsonbExpr(billingRecord)},
             true
           ),
           updated_at = NOW()
     WHERE id = ${sqlUuidExpr(jobId)}
    RETURNING ${JOB_SELECT_COLUMNS};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

/**
 * Atomically claims exclusive right to settle or release a terminal job's reservation.
 * Concurrent callers on the same or different server instances are serialized by PostgreSQL
 * row locking so only ONE caller receives the claimed job row.
 */
export async function claimCreationJobBillingFinalization(
  jobId: string,
  claimantId: string
): Promise<CreationProductionJobRecord | null> {
  const finalizingPatch = {
    billingStatus: 'finalizing',
    finalizingBy: claimantId,
    finalizingAt: new Date().toISOString(),
  };
  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET input_payload = jsonb_set(
             COALESCE(input_payload, '{}'::jsonb),
             '{billing}',
             (COALESCE(input_payload->'billing', '{}'::jsonb) || ${sqlJsonbExpr(finalizingPatch)})
             || jsonb_build_object('finalizingUntil', (NOW() + INTERVAL '60 seconds')::text),
             true
           ),
           updated_at = NOW()
     WHERE id = ${sqlUuidExpr(jobId)}
       AND status IN ('completed', 'failed', 'cancelled')
       AND (input_payload->'billing'->>'reservationId') IS NOT NULL
       AND (
         COALESCE(input_payload->'billing'->>'billingStatus', '') = 'reserved'
         OR (
           COALESCE(input_payload->'billing'->>'billingStatus', '') = 'finalizing'
           AND COALESCE((input_payload->'billing'->>'finalizingUntil')::timestamptz, to_timestamp(0)) < NOW()
         )
       )
    RETURNING ${JOB_SELECT_COLUMNS};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

export async function completeCreationJobBillingFinalization(params: {
  jobId: string;
  finalBilling: Record<string, any>;
  updatedCheckpoint?: Record<string, any> | null;
}): Promise<CreationProductionJobRecord | null> {
  const checkpointClause =
    params.updatedCheckpoint !== undefined
      ? `, checkpoint_json = ${sqlJsonbExpr(params.updatedCheckpoint)}`
      : '';
  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET input_payload = jsonb_set(
             COALESCE(input_payload, '{}'::jsonb),
             '{billing}',
             ${sqlJsonbExpr(params.finalBilling)},
             true
           )${checkpointClause},
           updated_at = NOW()
     WHERE id = ${sqlUuidExpr(params.jobId)}
    RETURNING ${JOB_SELECT_COLUMNS};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

export async function listCreationJobsNeedingBillingReconciliation(
  limit = 25
): Promise<CreationProductionJobRecord[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const sql = `
    SELECT ${JOB_SELECT_COLUMNS}
    FROM "Voice_Studio"."creation_production_jobs"
    WHERE status IN ('completed', 'failed', 'cancelled')
      AND (input_payload->'billing'->>'reservationId') IS NOT NULL
      AND (
        COALESCE(input_payload->'billing'->>'billingStatus', '') = 'reserved'
        OR (
          COALESCE(input_payload->'billing'->>'billingStatus', '') = 'finalizing'
          AND COALESCE((input_payload->'billing'->>'finalizingUntil')::timestamptz, to_timestamp(0)) < NOW()
        )
      )
    ORDER BY updated_at ASC
    LIMIT ${safeLimit};
  `;
  try {
    const res = await runSql(sql, true);
    return res.rows.map((r) => mapRowToJobRecord(res.columns, r));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('unexpected NULL detoast result')) {
      // OrioleDB/CuminDB can throw a transient detoast error on JSONB predicates over historical rows.
      return [];
    }
    throw err;
  }
}

export async function requestCreationJobCancellation(jobId: string): Promise<CreationProductionJobRecord | null> {
  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET status = CASE
             WHEN status = 'queued' THEN 'cancelled'
             WHEN status = 'running' THEN 'cancel_requested'
             ELSE status
           END,
           completed_at = CASE
             WHEN status = 'queued' THEN NOW()
             ELSE completed_at
           END,
           updated_at = NOW()
     WHERE id = ${sqlUuidExpr(jobId)}
    RETURNING ${JOB_SELECT_COLUMNS};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

export async function prepareRetryCreationJob(
  jobId: string,
  resetSteps: CreationJobStep[],
  nextInputPayload?: Record<string, any>
): Promise<CreationProductionJobRecord | null> {
  const payloadClause =
    nextInputPayload !== undefined ? `input_payload = ${sqlJsonbExpr(nextInputPayload)},` : '';
  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET status = 'queued',
           worker_id = NULL,
           worker_lease = NULL,
           error_code = NULL,
           error_message = NULL,
           completed_at = NULL,
           retry_count = retry_count + 1,
           ${payloadClause}
           steps_json = ${sqlJsonbExpr(resetSteps)},
           updated_at = NOW()
     WHERE id = ${sqlUuidExpr(jobId)}
       AND status IN ('failed', 'cancelled')
    RETURNING ${JOB_SELECT_COLUMNS};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

export async function isCreationJobCancellationRequested(jobId: string): Promise<boolean> {
  const sql = `
    SELECT status
    FROM "Voice_Studio"."creation_production_jobs"
    WHERE id = ${sqlUuidExpr(jobId)}
    LIMIT 1;
  `;
  const res = await runSql(sql, true);
  if (res.rows.length === 0) return false;
  const status = String(res.rows[0][0] || '');
  return status === 'cancel_requested' || status === 'cancelled';
}

export async function isCreationJobPauseRequested(jobId: string): Promise<boolean> {
  const job = await getCreationJobById(jobId);
  if (!job) return false;
  const s = job.checkpoint?.sessionState;
  return s === 'pause_requested' || s === 'paused' || Boolean(job.checkpoint?.pauseRequested);
}

// Per-job in-process mutex serializing session event appends & checkpoint state transitions
const jobCheckpointSerialQueues = new Map<string, Promise<unknown>>();

function runSerializedForJob<T>(jobId: string, op: () => Promise<T>): Promise<T> {
  const prev = jobCheckpointSerialQueues.get(jobId) || Promise.resolve();
  const next = prev.then(op, op);
  const tail = next.then(
    () => undefined,
    () => undefined
  );
  jobCheckpointSerialQueues.set(jobId, tail);
  tail.finally(() => {
    if (jobCheckpointSerialQueues.get(jobId) === tail) {
      jobCheckpointSerialQueues.delete(jobId);
    }
  });
  return next;
}

async function applyCheckpointMergePatch(params: {
  jobId: string;
  patch: Record<string, any>;
  extraSetClauses?: string[];
  whereClauses?: string[];
}): Promise<CreationProductionJobRecord | null> {
  const setClauses = ['updated_at = NOW()', ...(params.extraSetClauses || [])];
  if (!creationJobsSqlOverride) {
    setClauses.push(
      `checkpoint_json = COALESCE(checkpoint_json, '{}'::jsonb) || ${sqlJsonbExpr(params.patch)}`
    );
    const where = [`id = ${sqlUuidExpr(params.jobId)}`, ...(params.whereClauses || [])];
    const sql = `
      UPDATE "Voice_Studio"."creation_production_jobs"
         SET ${setClauses.join(', ')}
       WHERE ${where.join(' AND ')}
      RETURNING ${JOB_SELECT_COLUMNS};
    `;
    const res = await runSql(sql, false);
    if (res.rows.length === 0) return null;
    return mapRowToJobRecord(res.columns, res.rows[0]);
  }

  // Test mock compatibility: read-merge-write under serialized per-job queue using standard checkpoint_json = expr
  const current = await getCreationJobById(params.jobId);
  if (!current) return null;
  const mergedCp = { ...(current.checkpoint || {}), ...params.patch };
  const setWithCp = ['updated_at = NOW()', ...(params.extraSetClauses || []), `checkpoint_json = ${sqlJsonbExpr(mergedCp)}`];
  const where = [`id = ${sqlUuidExpr(params.jobId)}`, ...(params.whereClauses || [])];
  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET ${setWithCp.join(', ')}
     WHERE ${where.join(' AND ')}
    RETURNING ${JOB_SELECT_COLUMNS};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
}

/**
 * Atomically appends aCreationSessionEvent with strictly monotonic `seq` inside `checkpoint_json`,
 * preserving all unrelated peer checkpoint keys and guarding against concurrent emitters.
 */
export async function appendCreationJobSessionEventAtomic(
  jobId: string,
  eventWithoutSeq: CreationSessionEventInput,
  expectedWorkerId?: string,
  extraCheckpointPatch?: Record<string, any>
): Promise<{
  job: CreationProductionJobRecord;
  event: CreationSessionEvent;
  oldestRetainedSeq: number;
  latestSeq: number;
} | null> {
  return runSerializedForJob(jobId, async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const current = await getCreationJobById(jobId);
      if (!current) return null;
      if (expectedWorkerId && current.workerId !== expectedWorkerId) {
        return null;
      }

      const cp = (current.checkpoint || {}) as Record<string, any>;
      const prevLatestSeq = Number(cp.latestEventSeq || 0);
      const buffered = appendSessionEventBuffered(
        {
          events: Array.isArray(cp.sessionEvents) ? cp.sessionEvents : [],
          oldestRetainedSeq: Number(cp.oldestRetainedSeq || 0),
          latestSeq: prevLatestSeq,
        },
        eventWithoutSeq
      );

      const patch: Record<string, any> = {
        ...(extraCheckpointPatch || {}),
        generationSessionId: buffered.event.generationSessionId,
        sessionEvents: buffered.nextState.events,
        oldestRetainedSeq: buffered.oldestRetainedSeq,
        latestEventSeq: buffered.latestSeq,
      };

      const whereClauses: string[] = [];
      if (expectedWorkerId) {
        whereClauses.push(`worker_id = ${sqlTextExpr(expectedWorkerId)}`);
      }
      if (!creationJobsSqlOverride) {
        whereClauses.push(`COALESCE((checkpoint_json->>'latestEventSeq')::int, 0) = ${prevLatestSeq}`);
      }

      const updated = await applyCheckpointMergePatch({
        jobId,
        patch,
        whereClauses,
      });
      if (updated) {
        return {
          job: updated,
          event: buffered.event,
          oldestRetainedSeq: buffered.oldestRetainedSeq,
          latestSeq: buffered.latestSeq,
        };
      }
    }
    return null;
  });
}

/**
 * Cooperatively requests pause on an active job (`queued` -> paused immediately; `running` -> `pause_requested`).
 */
export async function requestCreationJobPause(jobId: string): Promise<CreationProductionJobRecord | null> {
  return runSerializedForJob(jobId, async () => {
    const current = await getCreationJobById(jobId);
    if (!current) return null;
    if (current.status === 'completed' || current.status === 'failed' || current.status === 'cancelled') {
      return current;
    }

    const cp = (current.checkpoint || {}) as Record<string, any>;
    const sessionId = String(cp.generationSessionId || current.inputPayload?.generationSessionId || current.id);
    const ts = new Date().toISOString();

    if (current.status === 'queued') {
      if (cp.sessionState === 'paused') return current;
      const buffered = appendSessionEventBuffered(
        {
          events: Array.isArray(cp.sessionEvents) ? cp.sessionEvents : [],
          oldestRetainedSeq: Number(cp.oldestRetainedSeq || 0),
          latestSeq: Number(cp.latestEventSeq || 0),
        },
        {
          generationSessionId: sessionId,
          jobId: current.id,
          projectId: current.projectId,
          type: 'generation_paused',
          payload: { pausedAt: ts, immediate: true },
        }
      );
      return applyCheckpointMergePatch({
        jobId,
        extraSetClauses: [`status = 'queued'`, `worker_id = NULL`, `worker_lease = NULL`],
        patch: {
          sessionState: 'paused',
          pauseRequested: false,
          pausedAt: ts,
          generationSessionId: sessionId,
          sessionEvents: buffered.nextState.events,
          oldestRetainedSeq: buffered.oldestRetainedSeq,
          latestEventSeq: buffered.latestSeq,
        },
      });
    }

    // status is 'running' or 'cancel_requested': mark cooperative pause_requested
    return applyCheckpointMergePatch({
      jobId,
      patch: {
        sessionState: 'pause_requested',
        pauseRequested: true,
        pauseRequestedAt: ts,
      },
    });
  });
}

/**
 * Transitions a paused running job cleanly back to `status = 'queued'` with `worker_id = NULL`
 * and `checkpoint.sessionState = 'paused'`, preserving all checkpoints & session events.
 */
export async function finalizePausedCreationJob(
  jobId: string,
  expectedWorkerId?: string,
  extraCheckpointPatch?: Record<string, any>
): Promise<CreationProductionJobRecord | null> {
  return runSerializedForJob(jobId, async () => {
    const current = await getCreationJobById(jobId);
    if (!current) return null;
    if (expectedWorkerId && current.workerId && current.workerId !== expectedWorkerId) {
      return null;
    }

    const cp = (current.checkpoint || {}) as Record<string, any>;
    const sessionId = String(cp.generationSessionId || current.inputPayload?.generationSessionId || current.id);
    const ts = new Date().toISOString();
    const buffered = appendSessionEventBuffered(
      {
        events: Array.isArray(cp.sessionEvents) ? cp.sessionEvents : [],
        oldestRetainedSeq: Number(cp.oldestRetainedSeq || 0),
        latestSeq: Number(cp.latestEventSeq || 0),
      },
      {
        generationSessionId: sessionId,
        jobId: current.id,
        projectId: current.projectId,
        type: 'generation_paused',
        payload: { pausedAt: ts, immediate: false },
      }
    );

    const whereClauses: string[] = [];
    if (expectedWorkerId) {
      whereClauses.push(`worker_id = ${sqlTextExpr(expectedWorkerId)}`);
    }

    return applyCheckpointMergePatch({
      jobId,
      extraSetClauses: [`status = 'queued'`, `worker_id = NULL`, `worker_lease = NULL`],
      whereClauses,
      patch: {
        ...(extraCheckpointPatch || {}),
        sessionState: 'paused',
        pauseRequested: false,
        pausedAt: ts,
        generationSessionId: sessionId,
        sessionEvents: buffered.nextState.events,
        oldestRetainedSeq: buffered.oldestRetainedSeq,
        latestEventSeq: buffered.latestSeq,
      },
    });
  });
}

/**
 * Resumes a paused job (`sessionState = 'paused' | 'pause_requested'`), restores `'active'` state,
 * appends `'generation_resumed'`, and kicks CreationJobRunner cleanly when live.
 */
export async function resumePausedCreationJob(
  jobId: string,
  options?: { skipKick?: boolean }
): Promise<CreationProductionJobRecord | null> {
  const resumed = await runSerializedForJob(jobId, async () => {
    const current = await getCreationJobById(jobId);
    if (!current) return null;
    if (current.status === 'completed' || current.status === 'failed' || current.status === 'cancelled') {
      return current;
    }

    const cp = (current.checkpoint || {}) as Record<string, any>;
    const sessionId = String(cp.generationSessionId || current.inputPayload?.generationSessionId || current.id);
    const ts = new Date().toISOString();
    const buffered = appendSessionEventBuffered(
      {
        events: Array.isArray(cp.sessionEvents) ? cp.sessionEvents : [],
        oldestRetainedSeq: Number(cp.oldestRetainedSeq || 0),
        latestSeq: Number(cp.latestEventSeq || 0),
      },
      {
        generationSessionId: sessionId,
        jobId: current.id,
        projectId: current.projectId,
        type: 'generation_resumed',
        payload: { resumedAt: ts },
      }
    );

    const extraSetClauses =
      current.status === 'queued'
        ? [`status = 'queued'`, `worker_id = NULL`, `worker_lease = NULL`]
        : [];

    return applyCheckpointMergePatch({
      jobId,
      extraSetClauses,
      patch: {
        sessionState: 'active',
        pauseRequested: false,
        resumedAt: ts,
        generationSessionId: sessionId,
        sessionEvents: buffered.nextState.events,
        oldestRetainedSeq: buffered.oldestRetainedSeq,
        latestEventSeq: buffered.latestSeq,
      },
    });
  });

  if (resumed && !options?.skipKick && !creationJobsSqlOverride) {
    try {
      const { CreationJobRunner } = require('./CreationJobRunner') as {
        CreationJobRunner: { kickJob: (id: string) => void };
      };
      CreationJobRunner.kickJob(resumed.id);
    } catch {
      // Safe no-op if called in isolated unit tests
    }
  }

  return resumed;
}

/**
 * Prepares a scoped retry (`scene` | `asset` | `full`) while preserving `completedPlan`,
 * `assetResolutionCheckpoint`, and session event history without double-charging credits.
 */
export async function prepareScopedRetryCreationJob(params: {
  jobId: string;
  scope: 'scene' | 'asset' | 'full';
  sceneId?: string;
  requirementId?: string;
  expectedSessionId?: string;
  resetSteps?: CreationJobStep[];
}): Promise<CreationProductionJobRecord | null> {
  return runSerializedForJob(params.jobId, async () => {
    const current = await getCreationJobById(params.jobId);
    if (!current) return null;

    const cp = (current.checkpoint || {}) as Record<string, any>;
    const currentSessionId = String(
      cp.generationSessionId || current.inputPayload?.generationSessionId || current.id
    );
    if (params.expectedSessionId && params.expectedSessionId !== currentSessionId) {
      return null;
    }

    // Do not hijack a non-paused actively running job
    const isPaused = cp.sessionState === 'paused' || cp.sessionState === 'pause_requested';
    if (current.status === 'running' && !isPaused) {
      return null;
    }

    const ts = new Date().toISOString();
    const retryScope = {
      scope: params.scope,
      ...(params.sceneId ? { sceneId: params.sceneId } : {}),
      ...(params.requirementId ? { requirementId: params.requirementId } : {}),
      alreadyBilled: current.inputPayload?.billing?.billingStatus === 'settled',
      requestedAt: ts,
    };

    const nextSceneStatuses =
      cp.sceneStatuses && typeof cp.sceneStatuses === 'object'
        ? { ...cp.sceneStatuses }
        : {};
    if (params.sceneId) {
      nextSceneStatuses[params.sceneId] = 'ASSET_PENDING';
    }

    const buffered = appendSessionEventBuffered(
      {
        events: Array.isArray(cp.sessionEvents) ? cp.sessionEvents : [],
        oldestRetainedSeq: Number(cp.oldestRetainedSeq || 0),
        latestSeq: Number(cp.latestEventSeq || 0),
      },
      {
        generationSessionId: currentSessionId,
        jobId: current.id,
        projectId: current.projectId,
        type: 'generation_resumed',
        ...(params.sceneId ? { sceneId: params.sceneId } : {}),
        ...(params.requirementId ? { requirementId: params.requirementId } : {}),
        payload: { retryScope, resumedAt: ts },
      }
    );

    const extraSetClauses = [
      `status = 'queued'`,
      `worker_id = NULL`,
      `worker_lease = NULL`,
      `error_code = NULL`,
      `error_message = NULL`,
      `completed_at = NULL`,
      `retry_count = retry_count + 1`,
      ...(params.resetSteps ? [`steps_json = ${sqlJsonbExpr(params.resetSteps)}`] : []),
    ];

    return applyCheckpointMergePatch({
      jobId: params.jobId,
      extraSetClauses,
      patch: {
        sessionState: 'active',
        pauseRequested: false,
        retryScope,
        sceneStatuses: nextSceneStatuses,
        generationSessionId: currentSessionId,
        sessionEvents: buffered.nextState.events,
        oldestRetainedSeq: buffered.oldestRetainedSeq,
        latestEventSeq: buffered.latestSeq,
      },
    });
  });
}

export async function readProjectBlocksRawSql(projectId: string): Promise<Record<string, any> | null> {
  const snap = await readProjectBlocksWithRevision(projectId);
  return snap ? snap.blocksJson : null;
}

export async function mergeProjectAiMetadataAtomic(
  projectId: string,
  aiPatch: Partial<ProjectAIMetadata>
): Promise<boolean> {
  const res = await mergeProjectPartialBlocksAtomic({
    projectId,
    patch: { aiMetadata: aiPatch },
  });
  return res.updated;
}

export async function mergeProjectAssetRegistryEntryAtomic(params: {
  projectId: string;
  contentHash: string;
  entry: Record<string, any>;
}): Promise<boolean> {
  const res = await mergeProjectPartialBlocksAtomic({
    projectId: params.projectId,
    patch: {
      assetRegistryEntry: {
        contentHash: params.contentHash,
        entry: params.entry,
      },
    },
  });
  return res.updated;
}

export async function persistClassicDirectorProjectBlocksAtomic(params: {
  projectId: string;
  builtProject: {
    timelineItems: any[];
    layers: any[];
    manualLayerCount: number;
    scenes: any[];
    assetSlots: Record<string, any>;
    styleTokens?: any;
    activePresetId: string;
  };
  aiMetadataPatch: Partial<ProjectAIMetadata>;
}): Promise<boolean> {
  const { projectId, builtProject, aiMetadataPatch } = params;
  const structuredTop = structureTimelineData(
    builtProject.timelineItems || [],
    Math.max(1, builtProject.manualLayerCount || builtProject.layers?.length || 2),
    builtProject.activePresetId || 'youtube',
    builtProject.layers || [],
    {
      scenes: builtProject.scenes,
      assetSlots: builtProject.assetSlots,
      styleTokens: builtProject.styleTokens,
      schemaRevision: '2.1',
    }
  ) as Record<string, any>;

  delete structuredTop.aiMetadata;

  const res = await materializeServerTimelineAtomic({
    projectId,
    timelineBlocks: structuredTop,
    aiMetadataPatch,
  });
  return res.updated;
}
