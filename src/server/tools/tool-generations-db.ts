import crypto from 'node:crypto';
import { hasuraPost } from '@/server/hasura-http';

export interface AiToolGenerationRecord {
  id: string;
  userId: string;
  projectId: string | null;
  toolId: string;
  title: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  inputJson: Record<string, unknown>;
  outputJson: Record<string, unknown>;
  assetUrls: string[];
  creditsUsed: number;
  provider: string | null;
  model: string | null;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let schemaEnsured = false;

function assertUuid(val: string, label: string): string {
  const clean = String(val || '').trim();
  if (!UUID_RE.test(clean)) {
    throw new Error(`Invalid ${label} UUID`);
  }
  return `'${clean}'::uuid`;
}

function sqlText(val: string | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  const b64 = Buffer.from(String(val), 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')`;
}

function sqlJsonb(val: unknown): string {
  const b64 = Buffer.from(JSON.stringify(val ?? {}), 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')::jsonb`;
}

async function runToolSql(sql: string, readOnly = false): Promise<{ columns: string[]; rows: (string | null)[][] }> {
  const url = (process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '').trim();
  const secret = (process.env.HASURA_ADMIN_SECRET || '').trim();
  if (!url || !secret) {
    throw new Error('HASURA_GRAPHQL_URL or HASURA_ADMIN_SECRET is not configured.');
  }
  const queryUrl = url.replace(/\/v1\/graphql\/?$/, '/v2/query');
  const res = await hasuraPost(
    queryUrl,
    { type: 'run_sql', args: { source: 'default', sql, read_only: readOnly } },
    { 'x-hasura-admin-secret': secret },
    { connectTimeoutsMs: [2500, 5000], requestTimeoutMs: 12_000 }
  );
  if (!res.ok) {
    throw new Error(`Hasura SQL failed (${res.status}): ${res.text.slice(0, 300)}`);
  }
  const parsed = JSON.parse(res.text);
  const result = parsed?.result;
  if (!Array.isArray(result) || result.length === 0) {
    return { columns: [], rows: [] };
  }
  const [columns, ...rows] = result;
  return { columns: columns as string[], rows };
}

export async function ensureAiToolGenerationsTable(): Promise<void> {
  if (schemaEnsured) return;
  const ddl = `
    CREATE TABLE IF NOT EXISTS "Voice_Studio"."ai_tool_generations" (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      project_id UUID NULL,
      tool_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
      input_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      output_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      asset_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
      credits_used INTEGER NOT NULL DEFAULT 0 CHECK (credits_used >= 0),
      provider TEXT NULL,
      model TEXT NULL,
      is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      archived_at TIMESTAMPTZ NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_tool_generations_user_tool_created
      ON "Voice_Studio"."ai_tool_generations" (user_id, tool_id, created_at DESC)
      WHERE archived_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_ai_tool_generations_user_project
      ON "Voice_Studio"."ai_tool_generations" (user_id, project_id, created_at DESC)
      WHERE archived_at IS NULL;
  `;
  await runToolSql(ddl, false);
  schemaEnsured = true;
}

function parseRow(columns: string[], row: (string | null)[]): AiToolGenerationRecord {
  const obj: Record<string, string | null> = {};
  columns.forEach((c, i) => {
    obj[c] = row[i];
  });
  const safeParse = <T,>(raw: string | null, fallback: T): T => {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };
  return {
    id: String(obj.id || ''),
    userId: String(obj.user_id || ''),
    projectId: obj.project_id ? String(obj.project_id) : null,
    toolId: String(obj.tool_id || ''),
    title: String(obj.title || ''),
    status: (obj.status as AiToolGenerationRecord['status']) || 'completed',
    inputJson: safeParse<Record<string, unknown>>(obj.input_json, {}),
    outputJson: safeParse<Record<string, unknown>>(obj.output_json, {}),
    assetUrls: safeParse<string[]>(obj.asset_urls, []),
    creditsUsed: Number(obj.credits_used ?? 0),
    provider: obj.provider ? String(obj.provider) : null,
    model: obj.model ? String(obj.model) : null,
    isFavorite: obj.is_favorite === 't' || obj.is_favorite === 'true',
    createdAt: String(obj.created_at || ''),
    updatedAt: String(obj.updated_at || ''),
  };
}

const SELECT_COLS = `id, user_id, project_id, tool_id, title, status, input_json, output_json, asset_urls, credits_used, provider, model, is_favorite, created_at, updated_at`;

export async function insertToolGeneration(params: {
  id?: string;
  userId: string;
  projectId?: string | null;
  toolId: string;
  title: string;
  status?: AiToolGenerationRecord['status'];
  inputJson?: Record<string, unknown>;
  outputJson?: Record<string, unknown>;
  assetUrls?: string[];
  creditsUsed?: number;
  provider?: string | null;
  model?: string | null;
}): Promise<AiToolGenerationRecord> {
  await ensureAiToolGenerationsTable();
  const id = params.id && UUID_RE.test(params.id) ? params.id : crypto.randomUUID();
  const userUuid = assertUuid(params.userId, 'userId');
  const projClause = params.projectId && UUID_RE.test(params.projectId) ? `'${params.projectId}'::uuid` : 'NULL';
  const status = params.status || 'completed';
  const credits = Math.max(0, Math.round(Number(params.creditsUsed ?? 0)));

  const sql = `
    INSERT INTO "Voice_Studio"."ai_tool_generations"
      (id, user_id, project_id, tool_id, title, status, input_json, output_json, asset_urls, credits_used, provider, model)
    VALUES
      ('${id}'::uuid, ${userUuid}, ${projClause}, ${sqlText(params.toolId)}, ${sqlText(params.title.slice(0, 200))}, ${sqlText(status)}, ${sqlJsonb(params.inputJson || {})}, ${sqlJsonb(params.outputJson || {})}, ${sqlJsonb(params.assetUrls || [])}, ${credits}, ${sqlText(params.provider || null)}, ${sqlText(params.model || null)})
    RETURNING ${SELECT_COLS};
  `;
  const res = await runToolSql(sql, false);
  if (!res.rows.length) {
    throw new Error('Failed to insert ai_tool_generations row');
  }
  return parseRow(res.columns, res.rows[0]);
}

export async function listToolGenerations(params: {
  userId: string;
  toolId?: string;
  projectId?: string;
  favoritesOnly?: boolean;
  limit?: number;
  offset?: number;
}): Promise<AiToolGenerationRecord[]> {
  await ensureAiToolGenerationsTable();
  const userUuid = assertUuid(params.userId, 'userId');
  const clauses = [`user_id = ${userUuid}`, `archived_at IS NULL`];
  if (params.toolId) {
    clauses.push(`tool_id = ${sqlText(params.toolId)}`);
  }
  if (params.projectId && UUID_RE.test(params.projectId)) {
    clauses.push(`project_id = '${params.projectId}'::uuid`);
  }
  if (params.favoritesOnly) {
    clauses.push(`is_favorite = TRUE`);
  }
  const limit = Math.min(Math.max(Number(params.limit || 30), 1), 100);
  const offset = Math.max(Number(params.offset || 0), 0);
  const sql = `
    SELECT ${SELECT_COLS}
      FROM "Voice_Studio"."ai_tool_generations"
     WHERE ${clauses.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT ${limit} OFFSET ${offset};
  `;
  const res = await runToolSql(sql, true);
  return res.rows.map((r) => parseRow(res.columns, r));
}

export async function getToolGenerationById(params: {
  id: string;
  userId: string;
}): Promise<AiToolGenerationRecord | null> {
  await ensureAiToolGenerationsTable();
  const idUuid = assertUuid(params.id, 'id');
  const userUuid = assertUuid(params.userId, 'userId');
  const sql = `
    SELECT ${SELECT_COLS}
      FROM "Voice_Studio"."ai_tool_generations"
     WHERE id = ${idUuid}
       AND user_id = ${userUuid}
       AND archived_at IS NULL
     LIMIT 1;
  `;
  const res = await runToolSql(sql, true);
  return res.rows.length ? parseRow(res.columns, res.rows[0]) : null;
}

export async function updateToolGeneration(params: {
  id: string;
  userId: string;
  isFavorite?: boolean;
  projectId?: string | null;
  title?: string;
}): Promise<AiToolGenerationRecord | null> {
  await ensureAiToolGenerationsTable();
  const idUuid = assertUuid(params.id, 'id');
  const userUuid = assertUuid(params.userId, 'userId');
  const sets = [`updated_at = NOW()`];
  if (typeof params.isFavorite === 'boolean') {
    sets.push(`is_favorite = ${params.isFavorite ? 'TRUE' : 'FALSE'}`);
  }
  if (params.projectId !== undefined) {
    sets.push(
      params.projectId && UUID_RE.test(params.projectId)
        ? `project_id = '${params.projectId}'::uuid`
        : `project_id = NULL`
    );
  }
  if (typeof params.title === 'string') {
    sets.push(`title = ${sqlText(params.title.slice(0, 200))}`);
  }
  const sql = `
    UPDATE "Voice_Studio"."ai_tool_generations"
       SET ${sets.join(', ')}
     WHERE id = ${idUuid}
       AND user_id = ${userUuid}
       AND archived_at IS NULL
    RETURNING ${SELECT_COLS};
  `;
  const res = await runToolSql(sql, false);
  return res.rows.length ? parseRow(res.columns, res.rows[0]) : null;
}

export async function archiveToolGeneration(params: {
  id: string;
  userId: string;
}): Promise<boolean> {
  await ensureAiToolGenerationsTable();
  const idUuid = assertUuid(params.id, 'id');
  const userUuid = assertUuid(params.userId, 'userId');
  const sql = `
    UPDATE "Voice_Studio"."ai_tool_generations"
       SET archived_at = NOW(), updated_at = NOW()
     WHERE id = ${idUuid}
       AND user_id = ${userUuid}
       AND archived_at IS NULL
    RETURNING id;
  `;
  const res = await runToolSql(sql, false);
  return res.rows.length > 0;
}
