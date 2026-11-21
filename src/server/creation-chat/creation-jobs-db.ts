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
import { structureTimelineData } from '@/lib/timeline-adapters';

function getHasuraSqlConfig(): { queryUrl: string; adminSecret: string } {
  const rawUrl =
    process.env.HASURA_GRAPHQL_URL ||
    process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL ||
    'https://graphql.muejam.com/v1/graphql';
  const adminSecret = process.env.HASURA_ADMIN_SECRET || '';
  const queryUrl = rawUrl.replace(/\/v1\/graphql\/?$/, '/v2/query');
  return { queryUrl, adminSecret };
}

function sqlUuidExpr(id: string): string {
  const safe = String(id || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safe)) {
    throw new Error(`Invalid UUID parameter: ${safe}`);
  }
  return `'${safe}'::uuid`;
}

function sqlTextExpr(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  const b64 = Buffer.from(String(value), 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')`;
}

function sqlJsonbExpr(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  const json = JSON.stringify(value);
  const b64 = Buffer.from(json, 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')::jsonb`;
}

async function runSql(sql: string, readOnly = false): Promise<{ columns: string[]; rows: any[][] }> {
  const { queryUrl, adminSecret } = getHasuraSqlConfig();
  if (!adminSecret) {
    throw new Error('HASURA_ADMIN_SECRET is missing on server; PostgreSQL job persistence unavailable.');
  }

  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(queryUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-admin-secret': adminSecret,
        },
        body: JSON.stringify({
          type: 'run_sql',
          args: {
            source: 'default',
            sql,
            read_only: readOnly,
          },
        }),
      });

      const text = await res.text();
      if (!res.ok) {
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < 3) {
          await new Promise((r) => setTimeout(r, 350 * attempt));
          continue;
        }
        throw new Error(`Hasura SQL failed (${res.status}): ${text.slice(0, 400)}`);
      }

      const parsed = JSON.parse(text);
      const result = parsed?.result;
      if (!Array.isArray(result) || result.length === 0) {
        return { columns: [], rows: [] };
      }
      const [columns, ...rows] = result;
      return { columns: columns as string[], rows };
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.cause?.code || err?.message || err);
      const isTransient =
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('ENOTFOUND') ||
        msg.includes('fetch failed');
      if (isTransient && attempt < 3) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
        continue;
      }
      throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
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

export async function createOrGetIdempotentCreationJob(params: {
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
  const idemExpr = params.idempotencyKey?.trim() ? sqlTextExpr(params.idempotencyKey.trim()) : 'NULL';

  if (params.idempotencyKey?.trim()) {
    const existingSql = `
      SELECT ${JOB_SELECT_COLUMNS}
      FROM "Voice_Studio"."creation_production_jobs"
      WHERE project_id = ${projUuid} AND idempotency_key = ${idemExpr}
      LIMIT 1;
    `;
    const existing = await runSql(existingSql, true);
    if (existing.rows.length > 0) {
      return {
        job: mapRowToJobRecord(existing.columns, existing.rows[0]),
        deduplicated: true,
      };
    }
  }

  // Prevent concurrent duplicate jobs of the same jobType for the same project (e.g. double-click / rapid Enter)
  const activeSameTypeSql = `
    SELECT ${JOB_SELECT_COLUMNS}
    FROM "Voice_Studio"."creation_production_jobs"
    WHERE project_id = ${projUuid}
      AND job_type = ${sqlTextExpr(params.jobType)}
      AND status IN ('queued', 'running')
    ORDER BY created_at DESC
    LIMIT 1;
  `;
  const activeSameType = await runSql(activeSameTypeSql, true);
  if (activeSameType.rows.length > 0) {
    return {
      job: mapRowToJobRecord(activeSameType.columns, activeSameType.rows[0]),
      deduplicated: true,
    };
  }

  const insertSql = `
    INSERT INTO "Voice_Studio"."creation_production_jobs" (
      project_id, user_id, job_type, status, execution_mode, idempotency_key,
      current_step_key, progress_percent, steps_json, input_payload
    )
    VALUES (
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
    )
    ON CONFLICT (project_id, idempotency_key) WHERE idempotency_key IS NOT NULL
    DO UPDATE SET updated_at = "Voice_Studio"."creation_production_jobs".updated_at
    RETURNING ${JOB_SELECT_COLUMNS}, (xmax <> 0) AS was_conflict;
  `;

  const res = await runSql(insertSql, false);
  if (res.rows.length === 0) {
    throw new Error('Failed to create creation production job row.');
  }
  const conflictIdx = res.columns.indexOf('was_conflict');
  const wasConflict =
    conflictIdx >= 0 && (res.rows[0][conflictIdx] === 't' || res.rows[0][conflictIdx] === 'true');
  return {
    job: mapRowToJobRecord(res.columns, res.rows[0]),
    deduplicated: wasConflict,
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
  const res = await runSql(sql, true);
  return res.rows.map((r) => mapRowToJobRecord(res.columns, r));
}

export async function claimNextCreationJob(
  workerId: string,
  leaseSeconds = 90
): Promise<CreationProductionJobRecord | null> {
  const safeLease = Math.max(30, Math.min(600, Math.floor(leaseSeconds)));
  const sql = `
    WITH candidate AS (
      SELECT id
      FROM "Voice_Studio"."creation_production_jobs"
      WHERE status = 'queued'
         OR (status = 'running' AND (worker_lease IS NULL OR worker_lease < NOW()))
      ORDER BY created_at ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    UPDATE "Voice_Studio"."creation_production_jobs" j
       SET status = 'running',
           worker_id = ${sqlTextExpr(workerId)},
           worker_lease = NOW() + (${safeLease} || ' seconds')::interval,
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
       AND (status = 'queued' OR (status = 'running' AND (worker_lease IS NULL OR worker_lease < NOW())))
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
  }
): Promise<CreationProductionJobRecord | null> {
  const setClauses: string[] = ['updated_at = NOW()'];

  if (patch.status !== undefined) {
    setClauses.push(`status = ${sqlTextExpr(patch.status)}`);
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
    setClauses.push(`checkpoint_json = ${sqlJsonbExpr(patch.checkpoint)}`);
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

  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET ${setClauses.join(', ')}
     WHERE id = ${sqlUuidExpr(jobId)}
    RETURNING ${JOB_SELECT_COLUMNS};
  `;

  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToJobRecord(res.columns, res.rows[0]);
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
  resetSteps: CreationJobStep[]
): Promise<CreationProductionJobRecord | null> {
  const sql = `
    UPDATE "Voice_Studio"."creation_production_jobs"
       SET status = 'queued',
           worker_id = NULL,
           worker_lease = NULL,
           error_code = NULL,
           error_message = NULL,
           completed_at = NULL,
           retry_count = retry_count + 1,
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

export async function readProjectBlocksRawSql(projectId: string): Promise<Record<string, any> | null> {
  const sql = `
    SELECT blocks_json
    FROM "Voice_Studio"."projects"
    WHERE id = ${sqlUuidExpr(projectId)}
    LIMIT 1;
  `;
  const res = await runSql(sql, true);
  if (res.rows.length === 0) return null;
  const parsed = parseJsonSafe(res.rows[0][0]);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

export async function mergeProjectAiMetadataAtomic(
  projectId: string,
  aiPatch: Partial<ProjectAIMetadata>
): Promise<boolean> {
  const sql = `
    SELECT "Voice_Studio".merge_project_ai_metadata_atomic(
      ${sqlUuidExpr(projectId)},
      ${sqlJsonbExpr(aiPatch)}
    );
  `;
  const res = await runSql(sql, false);
  return Boolean(res.rows?.[0]?.[0]);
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

  const projUuid = sqlUuidExpr(projectId);
  const sql = `
    BEGIN;
    UPDATE "Voice_Studio"."projects"
       SET blocks_json = COALESCE(blocks_json, '{}'::jsonb) || ${sqlJsonbExpr(structuredTop)}
     WHERE id = ${projUuid};
    SELECT "Voice_Studio".merge_project_ai_metadata_atomic(
      ${projUuid},
      ${sqlJsonbExpr(aiMetadataPatch)}
    );
    COMMIT;
  `;
  await runSql(sql, false);
  return true;
}
