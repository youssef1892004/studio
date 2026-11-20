/**
 * Persistent Server-Side Idempotency, In-Flight Coalescing, and Plan Fingerprint Cache
 * for POST /api/ai/creative-brain/plan and CreationJobRunner.
 *
 * Uses atomic PostgreSQL INSERT ... ON CONFLICT via Hasura /v2/query so protection works
 * across multiple backend instances (not just process-local memory).
 */

import crypto from 'node:crypto';
import type {
  CreativeBriefInput,
  CreativePlanValidationResult,
  CreativeProductionPlan,
} from '@/lib/creative-brain/types';

export interface PlanRequestTelemetry {
  requestedModel: string;
  returnedModel: string;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  promptCacheHitTokens: number;
  promptCacheMissTokens: number;
  totalTokens: number;
  retryCount: number;
  providerCalls: number;
  cacheHit: boolean;
  deduplicated: boolean;
  costUsd: number;
  latencyMs: number;
}

export interface CreativePlanRequestRecord {
  id: string;
  idempotencyKey: string;
  requestFingerprint: string;
  userId: string;
  projectId: string | null;
  status: 'running' | 'completed' | 'failed';
  revisionNumber: number;
  isExplicitRegeneration: boolean;
  plan: CreativeProductionPlan | null;
  validation: CreativePlanValidationResult | null;
  telemetry: PlanRequestTelemetry | null;
  errorCode: string | null;
  errorMessage: string | null;
  leaseExpiresAt: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

function getHasuraSqlConfig(): { sqlUrl: string; adminSecret: string } {
  const graphqlUrl =
    process.env.HASURA_GRAPHQL_URL ||
    process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL ||
    'https://graphql.muejam.com/v1/graphql';
  const sqlUrl = graphqlUrl.replace(/\/v1\/graphql\/?$/, '/v2/query');
  const adminSecret = process.env.HASURA_ADMIN_SECRET || '';
  if (!adminSecret) {
    throw new Error('HASURA_ADMIN_SECRET is required for persistent plan idempotency.');
  }
  return { sqlUrl, adminSecret };
}

function sqlTextExpr(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  const b64 = Buffer.from(String(value), 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')`;
}

function sqlJsonbExpr(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  const jsonStr = JSON.stringify(value);
  const b64 = Buffer.from(jsonStr, 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')::jsonb`;
}

function sqlUuidExpr(value: string | null | undefined): string {
  if (!value) return 'NULL';
  const trimmed = String(value).trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    return 'NULL';
  }
  return `'${trimmed}'::uuid`;
}

async function runSql(
  sql: string,
  readOnly = false
): Promise<{ columns: string[]; rows: string[][] }> {
  const { sqlUrl, adminSecret } = getHasuraSqlConfig();
  let lastErr: any = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(sqlUrl, {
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
        if (res.status >= 500 && attempt < 3) {
          await new Promise((r) => setTimeout(r, 300 * attempt));
          continue;
        }
        throw new Error(`Hasura SQL failed (${res.status}): ${text.slice(0, 300)}`);
      }
      const data = JSON.parse(text);
      if (data.result_type === 'CommandOk' || !Array.isArray(data.result)) {
        return { columns: [], rows: [] };
      }
      const [columns, ...rows] = data.result as string[][];
      return { columns: columns || [], rows: rows || [] };
    } catch (err: any) {
      lastErr = err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error('SQL execution failed');
}

function parseJsonCol<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || raw === 'NULL') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const SELECT_COLS = `
  id, idempotency_key, request_fingerprint, user_id, project_id, status,
  revision_number, is_explicit_regeneration, plan_json, validation_json,
  telemetry_json, error_code, error_message, lease_expires_at,
  created_at, updated_at, completed_at
`;

function mapRow(columns: string[], row: string[]): CreativePlanRequestRecord {
  const obj: Record<string, string | null> = {};
  columns.forEach((c, idx) => {
    const val = row[idx];
    obj[c] = val === 'NULL' ? null : val;
  });
  return {
    id: String(obj.id),
    idempotencyKey: String(obj.idempotency_key),
    requestFingerprint: String(obj.request_fingerprint),
    userId: String(obj.user_id),
    projectId: obj.project_id || null,
    status: (obj.status as CreativePlanRequestRecord['status']) || 'running',
    revisionNumber: Number(obj.revision_number) || 1,
    isExplicitRegeneration: obj.is_explicit_regeneration === 't' || obj.is_explicit_regeneration === 'true',
    plan: parseJsonCol<CreativeProductionPlan | null>(obj.plan_json, null),
    validation: parseJsonCol<CreativePlanValidationResult | null>(obj.validation_json, null),
    telemetry: parseJsonCol<PlanRequestTelemetry | null>(obj.telemetry_json, null),
    errorCode: obj.error_code || null,
    errorMessage: obj.error_message || null,
    leaseExpiresAt: String(obj.lease_expires_at),
    createdAt: String(obj.created_at),
    updatedAt: String(obj.updated_at),
    completedAt: obj.completed_at || null,
  };
}

/**
 * Computes a deterministic, stable SHA-256 fingerprint for a creative plan request.
 * Identical normalized inputs always yield the exact same fingerprint.
 */
export function computeCreativePlanFingerprint(params: {
  userId: string;
  projectId?: string | null;
  input: CreativeBriefInput;
}): string {
  const { userId, projectId, input } = params;
  const normalizedAssets = (input.availableAssets || [])
    .map((a) => ({
      id: a.id,
      type: a.mediaType,
      role: a.role || '',
      url: a.url || '',
    }))
    .sort((a, b) => `${a.id}:${a.url}`.localeCompare(`${b.id}:${b.url}`));

  const canonical = {
    v: '1',
    userId: (userId || '').trim().toLowerCase(),
    projectId: (projectId || input.projectId || '').trim().toLowerCase(),
    brief: (input.brief || '').trim().replace(/\s+/g, ' '),
    targetAudience: (input.targetAudience || '').trim().replace(/\s+/g, ' '),
    videoPurpose: (input.videoPurpose || '').trim().replace(/\s+/g, ' '),
    language: input.language || 'auto',
    durationSec: Math.round(Number(input.durationSec) || 30),
    platform: (input.platform || 'youtube').trim().toLowerCase(),
    aspectRatio: input.aspectRatio || '16:9',
    brand: {
      brandName: (input.brandIdentity?.brandName || '').trim(),
      primaryColor: (input.brandIdentity?.primaryColor || '').trim().toLowerCase(),
      accentColor: (input.brandIdentity?.accentColor || '').trim().toLowerCase(),
      toneOfVoice: (input.brandIdentity?.toneOfVoice || '').trim(),
      logoUrl: (input.brandIdentity?.logoUrl || '').trim(),
    },
    visualPrefs: {
      aestheticDirection: (input.visualPreferences?.aestheticDirection || '').trim(),
      pacingPreference: input.visualPreferences?.pacingPreference || '',
      colorMood: (input.visualPreferences?.colorMood || '').trim(),
      referenceNotes: (input.visualPreferences?.referenceNotes || '').trim(),
    },
    assets: normalizedAssets,
  };

  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function deriveStablePlanIdempotencyKey(params: {
  fingerprint: string;
  clientIdempotencyKey?: string | null;
  forceRegenerate?: boolean;
  revisionNonce?: string | number | null;
}): string {
  const raw = (params.clientIdempotencyKey || '').trim();
  if (raw.length >= 8 && raw.length <= 160) {
    return raw;
  }
  if (params.forceRegenerate) {
    const nonce = params.revisionNonce ?? Date.now();
    return `plan_regen_${params.fingerprint.slice(0, 24)}_${nonce}`;
  }
  return `plan_fp_${params.fingerprint.slice(0, 40)}`;
}

/**
 * Looks up a valid completed plan with the exact same request fingerprint (Plan Cache).
 */
export async function findCachedCompletedPlan(params: {
  userId: string;
  projectId?: string | null;
  fingerprint: string;
}): Promise<CreativePlanRequestRecord | null> {
  const userExpr = sqlUuidExpr(params.userId);
  if (userExpr === 'NULL') return null;
  const projFilter = params.projectId
    ? `AND project_id = ${sqlUuidExpr(params.projectId)}`
    : `AND project_id IS NULL`;

  const sql = `
    SELECT ${SELECT_COLS}
    FROM "Voice_Studio"."creative_plan_requests"
    WHERE user_id = ${userExpr}
      ${projFilter}
      AND request_fingerprint = ${sqlTextExpr(params.fingerprint)}
      AND status = 'completed'
      AND plan_json IS NOT NULL
    ORDER BY completed_at DESC
    LIMIT 1;
  `;
  const res = await runSql(sql, true);
  if (res.rows.length === 0) return null;
  return mapRow(res.columns, res.rows[0]);
}

/**
 * Atomically claims or retrieves an idempotent plan generation request.
 * - If an existing row matches `idempotencyKey`, returns `{ record, isOwner: false }`.
 * - If an active unexpired `running` row exists for the same `(userId, fingerprint)` when `!forceRegenerate`, returns `{ record, isOwner: false }` to coalesce concurrent duplicate clicks/retries.
 * - Otherwise atomically inserts a new `running` row and returns `{ record, isOwner: true }`.
 */
export async function acquireOrJoinPlanRequest(params: {
  idempotencyKey: string;
  requestFingerprint: string;
  userId: string;
  projectId?: string | null;
  isExplicitRegeneration: boolean;
}): Promise<{ record: CreativePlanRequestRecord; isOwner: boolean }> {
  const userExpr = sqlUuidExpr(params.userId);
  const projExpr = sqlUuidExpr(params.projectId);
  const idemExpr = sqlTextExpr(params.idempotencyKey);
  const fpExpr = sqlTextExpr(params.requestFingerprint);

  // 1. Check for an active unexpired in-flight request with the same fingerprint (unless explicit regeneration)
  if (!params.isExplicitRegeneration) {
    const activeSql = `
      SELECT ${SELECT_COLS}
      FROM "Voice_Studio"."creative_plan_requests"
      WHERE user_id = ${userExpr}
        AND request_fingerprint = ${fpExpr}
        AND status = 'running'
        AND lease_expires_at > NOW()
      ORDER BY created_at DESC
      LIMIT 1;
    `;
    const activeRes = await runSql(activeSql, true);
    if (activeRes.rows.length > 0) {
      return { record: mapRow(activeRes.columns, activeRes.rows[0]), isOwner: false };
    }
  }

  // 2. Compute next revision number for explicit regenerations
  let revisionNumber = 1;
  if (params.isExplicitRegeneration) {
    const revSql = `
      SELECT COALESCE(MAX(revision_number), 0) + 1 AS next_rev
      FROM "Voice_Studio"."creative_plan_requests"
      WHERE user_id = ${userExpr}
        AND request_fingerprint = ${fpExpr};
    `;
    const revRes = await runSql(revSql, true);
    revisionNumber = Number(revRes.rows?.[0]?.[0]) || 1;
  }

  // 3. Atomic INSERT ... ON CONFLICT returning PostgreSQL (xmax = 0) to know exact ownership
  const insertSql = `
    INSERT INTO "Voice_Studio"."creative_plan_requests" (
      idempotency_key, request_fingerprint, user_id, project_id, status,
      revision_number, is_explicit_regeneration, lease_expires_at
    )
    VALUES (
      ${idemExpr},
      ${fpExpr},
      ${userExpr},
      ${projExpr},
      'running',
      ${revisionNumber},
      ${params.isExplicitRegeneration ? 'TRUE' : 'FALSE'},
      NOW() + INTERVAL '12 minutes'
    )
    ON CONFLICT (idempotency_key)
    DO UPDATE SET
      status = CASE
        WHEN "Voice_Studio"."creative_plan_requests".status = 'failed'
          OR ("Voice_Studio"."creative_plan_requests".status = 'running' AND "Voice_Studio"."creative_plan_requests".lease_expires_at < NOW())
        THEN 'running'
        ELSE "Voice_Studio"."creative_plan_requests".status
      END,
      lease_expires_at = CASE
        WHEN "Voice_Studio"."creative_plan_requests".status = 'failed'
          OR ("Voice_Studio"."creative_plan_requests".status = 'running' AND "Voice_Studio"."creative_plan_requests".lease_expires_at < NOW())
        THEN NOW() + INTERVAL '12 minutes'
        ELSE "Voice_Studio"."creative_plan_requests".lease_expires_at
      END,
      updated_at = NOW()
    RETURNING
      ${SELECT_COLS},
      (xmax = 0) AS inserted_fresh,
      (status = 'running' AND updated_at >= NOW() - INTERVAL '2 seconds' AND error_message IS NOT NULL) AS reclaimed_failed;
  `;

  const res = await runSql(insertSql, false);
  if (res.rows.length === 0) {
    throw new Error('Failed to acquire creative plan request lock.');
  }

  const cols = res.columns;
  const row = res.rows[0];
  const insertedFreshIdx = cols.indexOf('inserted_fresh');
  const reclaimedIdx = cols.indexOf('reclaimed_failed');
  const insertedFresh = row[insertedFreshIdx] === 't' || row[insertedFreshIdx] === 'true';
  const reclaimed = row[reclaimedIdx] === 't' || row[reclaimedIdx] === 'true';

  const record = mapRow(cols, row);
  return {
    record,
    isOwner: insertedFresh || reclaimed,
  };
}

export async function getPlanRequestByIdempotencyKey(
  idempotencyKey: string
): Promise<CreativePlanRequestRecord | null> {
  const sql = `
    SELECT ${SELECT_COLS}
    FROM "Voice_Studio"."creative_plan_requests"
    WHERE idempotency_key = ${sqlTextExpr(idempotencyKey)}
    LIMIT 1;
  `;
  const res = await runSql(sql, true);
  if (res.rows.length === 0) return null;
  return mapRow(res.columns, res.rows[0]);
}

export async function markPlanRequestCompleted(params: {
  idempotencyKey: string;
  plan: CreativeProductionPlan;
  validation: CreativePlanValidationResult;
  telemetry: PlanRequestTelemetry;
}): Promise<void> {
  const sql = `
    UPDATE "Voice_Studio"."creative_plan_requests"
    SET
      status = 'completed',
      plan_json = ${sqlJsonbExpr(params.plan)},
      validation_json = ${sqlJsonbExpr(params.validation)},
      telemetry_json = ${sqlJsonbExpr(params.telemetry)},
      error_code = NULL,
      error_message = NULL,
      completed_at = NOW(),
      updated_at = NOW()
    WHERE idempotency_key = ${sqlTextExpr(params.idempotencyKey)};
  `;
  await runSql(sql, false);
}

export async function markPlanRequestFailed(params: {
  idempotencyKey: string;
  errorCode: string;
  errorMessage: string;
  telemetry?: Partial<PlanRequestTelemetry>;
}): Promise<void> {
  const sql = `
    UPDATE "Voice_Studio"."creative_plan_requests"
    SET
      status = 'failed',
      error_code = ${sqlTextExpr(params.errorCode)},
      error_message = ${sqlTextExpr(params.errorMessage)},
      telemetry_json = COALESCE(${sqlJsonbExpr(params.telemetry || null)}, telemetry_json),
      updated_at = NOW()
    WHERE idempotency_key = ${sqlTextExpr(params.idempotencyKey)};
  `;
  await runSql(sql, false);
}

/**
 * Waits for an already-running plan request owned by another concurrent HTTP request/instance
 * to complete, polling PostgreSQL every 1.2s up to `maxWaitMs`.
 */
export async function waitForInFlightPlanRequest(
  idempotencyKey: string,
  maxWaitMs = 480_000
): Promise<CreativePlanRequestRecord | null> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const rec = await getPlanRequestByIdempotencyKey(idempotencyKey);
    if (!rec) return null;
    if (rec.status === 'completed' || rec.status === 'failed') {
      return rec;
    }
    if (new Date(rec.leaseExpiresAt).getTime() < Date.now()) {
      return rec;
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  return getPlanRequestByIdempotencyKey(idempotencyKey);
}
