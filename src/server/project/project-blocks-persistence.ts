import { hasuraPost } from '@/server/hasura-http';
import { extractTimelineRevision, computeAiMetadataDelta } from '@/lib/timeline-revision';
import { compactProjectAiMetadataForPersistence } from '@/lib/persistence/creative-metadata-compactor';
import type { ProjectAIMetadata } from '@/lib/types';

export { extractTimelineRevision, computeAiMetadataDelta };

/**
 * Shared Atomic Persistence Helper for `"Voice_Studio"."projects".blocks_json`
 *
 * Prevents lost updates and silent full-document overwrites without schema changes:
 * 1. Timeline saves (`saveTimelineWithCasAtomic`) enforce atomic row-locked compare-and-swap
 *    on `blocks_json.timelineRevision` (`0, 1, 2, ...`), increment `timelineRevision` on commit,
 *    return `conflict` (`409`) with the latest server revision + state on stale writes, and
 *    preserve concurrent `aiMetadata`, `projectAssetRegistry`, `assetAnalyses`, and sibling keys.
 * 2. Partial updates (`mergeProjectPartialBlocksAtomic`) lock the project row (`pg_advisory_xact_lock`
 *    + `SELECT ... FOR UPDATE`) and merge only the targeted JSONB paths without touching `layers`,
 *    `scenes`, `assetSlots`, `styleTokens`, or `timelineRevision`.
 * 3. Server-side timeline materialization (`materializeServerTimelineAtomic`) atomically writes
 *    generated timeline structures while preserving `projectAssetRegistry` / `assetAnalyses` and
 *    incrementing `timelineRevision` so open editor tabs detect the change rather than overwriting it.
 */

export interface SqlTupleResult {
  columns: string[];
  rows: (string | null)[][];
}

export interface SqlRunnerOptions {
  retryTransient5xx?: boolean;
  maxTransientRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
}

export type SqlRunnerFn = (
  sql: string,
  readOnly?: boolean,
  options?: SqlRunnerOptions
) => Promise<SqlTupleResult>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getHasuraSqlConfig(): { sqlUrl: string; adminSecret: string } {
  const graphqlUrl =
    process.env.HASURA_GRAPHQL_URL ||
    process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL ||
    'https://graphql.muejam.com/v1/graphql';
  const sqlUrl = graphqlUrl.replace(/\/v1\/graphql\/?$/, '/v2/query');
  const adminSecret = process.env.HASURA_ADMIN_SECRET || '';
  if (!adminSecret) {
    throw new Error('HASURA_ADMIN_SECRET is required for atomic project persistence.');
  }
  return { sqlUrl, adminSecret };
}

export async function defaultHasuraSqlRunner(
  sql: string,
  readOnly: boolean = false,
  options?: SqlRunnerOptions
): Promise<SqlTupleResult> {
  const { sqlUrl, adminSecret } = getHasuraSqlConfig();
  const payload = {
    type: 'run_sql',
    args: {
      source: 'default',
      read_only: readOnly,
      sql,
    },
  };

  const retryTransient5xx = readOnly ? true : Boolean(options?.retryTransient5xx);

  const res = await hasuraPost(
    sqlUrl,
    payload,
    { 'x-hasura-admin-secret': adminSecret },
    {
      connectTimeoutsMs: [5_000, 10_000],
      requestTimeoutMs: 25_000,
      retryTransient5xx,
      maxTransientRetries: options?.maxTransientRetries ?? 3,
      baseBackoffMs: options?.baseBackoffMs ?? 250,
      maxBackoffMs: options?.maxBackoffMs ?? 2_000,
    }
  );

  if (!res.ok) {
    throw new Error(`Hasura SQL error (${res.status}): ${res.text.slice(0, 300)}`);
  }

  const parsed = JSON.parse(res.text);
  const result: (string | null)[][] = parsed?.result || [];
  if (result.length === 0) {
    return { columns: [], rows: [] };
  }
  return {
    columns: (result[0] || []).map((c) => String(c ?? '')),
    rows: result.slice(1),
  };
}

let activeSqlRunnerOverride: SqlRunnerFn | null = null;

/**
 * Test-only hook allowing concurrency regression suites to inject a local transactional
 * SQL/state runner without touching production Hasura data.
 */
export function setProjectPersistenceSqlRunnerForTests(runner: SqlRunnerFn | null): void {
  activeSqlRunnerOverride = runner;
}

function getRunner(explicitRunner?: SqlRunnerFn): SqlRunnerFn {
  return explicitRunner || activeSqlRunnerOverride || defaultHasuraSqlRunner;
}

function assertValidUuid(id: string): string {
  const trimmed = String(id || '').trim();
  if (!UUID_RE.test(trimmed)) {
    throw new Error(`Invalid project UUID: "${trimmed}"`);
  }
  return `'${trimmed}'::uuid`;
}

function sqlTextExpr(value: string): string {
  const b64 = Buffer.from(String(value), 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')`;
}

function sqlJsonbExpr(value: unknown): string {
  const serialized = JSON.stringify(value ?? {});
  const b64 = Buffer.from(serialized, 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')::jsonb`;
}

function parseJsonObjectSafe(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, any>;
  }
  return {};
}

function pickTimelineOwnedPayload(timelineBlocks: Record<string, any>): Record<string, any> {
  if (!timelineBlocks || typeof timelineBlocks !== 'object' || Array.isArray(timelineBlocks)) {
    throw new Error('Invalid timeline payload: expected structured ProjectDataV2 object.');
  }
  if (!Array.isArray(timelineBlocks.layers)) {
    throw new Error('Invalid timeline payload: layers array is required.');
  }

  const owned: Record<string, any> = {
    version: typeof timelineBlocks.version === 'number' ? timelineBlocks.version : 2,
    kind: timelineBlocks.kind || 'projectData',
    schemaRevision: timelineBlocks.schemaRevision || '2.0',
    layers: timelineBlocks.layers,
    settings:
      timelineBlocks.settings && typeof timelineBlocks.settings === 'object'
        ? timelineBlocks.settings
        : {},
  };

  if (Array.isArray(timelineBlocks.scenes) && timelineBlocks.scenes.length > 0) {
    owned.scenes = timelineBlocks.scenes;
  }
  if (
    timelineBlocks.assetSlots &&
    typeof timelineBlocks.assetSlots === 'object' &&
    !Array.isArray(timelineBlocks.assetSlots) &&
    Object.keys(timelineBlocks.assetSlots).length > 0
  ) {
    owned.assetSlots = timelineBlocks.assetSlots;
  }
  if (timelineBlocks.styleTokens !== undefined && timelineBlocks.styleTokens !== null) {
    owned.styleTokens = timelineBlocks.styleTokens;
  }

  return owned;
}

function buildDeepMergedMetaSqlExpr(curMetaSql: string, patchMetaExpr: string, preferDbRegistryOnCollision: boolean): string {
  const curAnalyses = `CASE WHEN (${curMetaSql}->'assetAnalyses') IS NOT NULL AND jsonb_typeof(${curMetaSql}->'assetAnalyses') = 'object' THEN ${curMetaSql}->'assetAnalyses' ELSE '{}'::jsonb END`;
  const patchAnalyses = `CASE WHEN ((${patchMetaExpr})->'assetAnalyses') IS NOT NULL AND jsonb_typeof((${patchMetaExpr})->'assetAnalyses') = 'object' THEN (${patchMetaExpr})->'assetAnalyses' ELSE '{}'::jsonb END`;

  const curReg = `CASE WHEN (${curMetaSql}->'projectAssetRegistry') IS NOT NULL AND jsonb_typeof(${curMetaSql}->'projectAssetRegistry') = 'object' THEN ${curMetaSql}->'projectAssetRegistry' ELSE '{}'::jsonb END`;
  const patchReg = `CASE WHEN ((${patchMetaExpr})->'projectAssetRegistry') IS NOT NULL AND jsonb_typeof((${patchMetaExpr})->'projectAssetRegistry') = 'object' THEN (${patchMetaExpr})->'projectAssetRegistry' ELSE '{}'::jsonb END`;

  const regUnionExpr = preferDbRegistryOnCollision
    ? `((${patchReg}) || (${curReg}))`
    : `((${curReg}) || (${patchReg}))`;

  return `
    (
      CASE
        WHEN ((${patchMetaExpr}) ? 'projectAssetRegistry') OR (${curMetaSql} ? 'projectAssetRegistry')
        THEN jsonb_set(
          CASE
            WHEN ((${patchMetaExpr}) ? 'assetAnalyses') OR (${curMetaSql} ? 'assetAnalyses')
            THEN jsonb_set((${curMetaSql} || (${patchMetaExpr})), '{assetAnalyses}', ((${curAnalyses}) || (${patchAnalyses})), true)
            ELSE (${curMetaSql} || (${patchMetaExpr}))
          END,
          '{projectAssetRegistry}',
          ${regUnionExpr},
          true
        )
        WHEN ((${patchMetaExpr}) ? 'assetAnalyses') OR (${curMetaSql} ? 'assetAnalyses')
        THEN jsonb_set((${curMetaSql} || (${patchMetaExpr})), '{assetAnalyses}', ((${curAnalyses}) || (${patchAnalyses})), true)
        ELSE (${curMetaSql} || (${patchMetaExpr}))
      END
    )
  `;
}

export type SaveTimelineCasResult =
  | {
      status: 'saved';
      revision: number;
      blocksJson: Record<string, any>;
    }
  | {
      status: 'conflict';
      currentRevision: number;
      latestBlocksJson: Record<string, any>;
    }
  | {
      status: 'not_found';
    };

/**
 * Atomically saves Timeline state using optimistic concurrency (`expectedRevision` CAS):
 * - Acquires `pg_advisory_xact_lock` + `FOR UPDATE` row lock on `"Voice_Studio"."projects"`.
 * - Verifies `current_rev === expectedRevision`.
 * - If stale: modifies zero rows and returns `status: 'conflict'` with `currentRevision` + `latestBlocksJson`.
 * - If current: writes timeline-owned fields, deep-merges only `aiMetadataDelta` while preserving
 *   concurrent `aiMetadata`, `projectAssetRegistry`, `assetAnalyses`, and sibling keys, and increments
 *   `timelineRevision = current_rev + 1` in the same atomic statement.
 */
export async function saveTimelineWithCasAtomic(params: {
  projectId: string;
  expectedRevision: number;
  timelineBlocks: Record<string, any>;
  aiMetadataDelta?: Partial<ProjectAIMetadata>;
  /**
   * When true, omits serializing and returning the full `blocks_json` payload on a successful
   * CAS save (returning only `{ status: 'saved', revision, blocksJson: {} }`), while STILL
   * returning the full `latestBlocksJson` on a `409` conflict so client reconciliation works.
   */
  omitBlocksOnSave?: boolean;
  sqlRunner?: SqlRunnerFn;
  sqlOptions?: SqlRunnerOptions;
}): Promise<SaveTimelineCasResult> {
  const {
    projectId,
    expectedRevision,
    timelineBlocks,
    aiMetadataDelta,
    omitBlocksOnSave = false,
    sqlRunner,
    sqlOptions,
  } = params;

  if (
    typeof expectedRevision !== 'number' ||
    !Number.isInteger(expectedRevision) ||
    expectedRevision < 0
  ) {
    const latest = await readProjectBlocksWithRevision(projectId, sqlRunner);
    if (!latest) return { status: 'not_found' };
    return {
      status: 'conflict',
      currentRevision: latest.revision,
      latestBlocksJson: latest.blocksJson,
    };
  }

  const projUuidExpr = assertValidUuid(projectId);
  const timelineOwned = pickTimelineOwnedPayload(timelineBlocks);
  const timelineJsonExpr = sqlJsonbExpr(timelineOwned);
  const compactedAiDelta = aiMetadataDelta
    ? compactProjectAiMetadataForPersistence(aiMetadataDelta as ProjectAIMetadata)
    : undefined;
  const hasAiDelta = Boolean(compactedAiDelta && Object.keys(compactedAiDelta).length > 0);
  const aiDeltaExpr = sqlJsonbExpr(hasAiDelta ? compactedAiDelta : {});
  const mergedMetaSql = buildDeepMergedMetaSqlExpr('c.meta', 'c.patch_meta', true);

  const savedBlocksSelectSql = omitBlocksOnSave
    ? `'{}'::text`
    : `COALESCE((SELECT u.blocks_json::text FROM upd u LIMIT 1), '{}'::text)`;

  const sql = `
    WITH lock_guard AS (
      SELECT pg_advisory_xact_lock(hashtext((${projUuidExpr})::text)) AS locked
    ),
    cur AS (
      SELECT
        p.id,
        CASE
          WHEN p.blocks_json IS NOT NULL AND jsonb_typeof(p.blocks_json) = 'object'
          THEN p.blocks_json
          ELSE '{}'::jsonb
        END AS blk
      FROM "Voice_Studio"."projects" p
      CROSS JOIN lock_guard
      WHERE p.id = ${projUuidExpr}
      FOR UPDATE OF p
    ),
    cur_norm AS (
      SELECT
        cur.id,
        cur.blk,
        CASE
          WHEN (cur.blk ? 'timelineRevision') AND jsonb_typeof(cur.blk->'timelineRevision') = 'number'
          THEN (cur.blk->>'timelineRevision')::bigint
          ELSE 0
        END AS current_rev,
        CASE
          WHEN (cur.blk->'aiMetadata') IS NOT NULL AND jsonb_typeof(cur.blk->'aiMetadata') = 'object'
          THEN cur.blk->'aiMetadata'
          ELSE '{}'::jsonb
        END AS meta,
        (${timelineJsonExpr}) AS timeline_owned,
        (${aiDeltaExpr}) AS patch_meta
      FROM cur
    ),
    prepared AS (
      SELECT
        c.id,
        c.blk,
        c.current_rev,
        (c.current_rev = ${expectedRevision}) AS rev_matches,
        jsonb_set(
          CASE
            WHEN ${hasAiDelta ? 'TRUE' : 'FALSE'} OR (c.blk ? 'aiMetadata')
            THEN jsonb_set(
              ((c.blk - 'scenes' - 'assetSlots' - 'styleTokens' - 'items') || c.timeline_owned),
              '{aiMetadata}',
              ${mergedMetaSql},
              true
            )
            ELSE ((c.blk - 'scenes' - 'assetSlots' - 'styleTokens' - 'items') || c.timeline_owned)
          END,
          '{timelineRevision}',
          to_jsonb(c.current_rev + 1),
          true
        ) AS next_blk
      FROM cur_norm c
    ),
    upd AS (
      UPDATE "Voice_Studio"."projects" p
         SET blocks_json = pr.next_blk
        FROM prepared pr
       WHERE p.id = pr.id
         AND pr.rev_matches
      RETURNING p.id, p.blocks_json, (pr.current_rev + 1) AS new_rev
    )
    SELECT
      EXISTS (SELECT 1 FROM cur_norm) AS project_found,
      EXISTS (SELECT 1 FROM upd) AS did_update,
      COALESCE(
        (SELECT u.new_rev FROM upd u LIMIT 1),
        (SELECT cn.current_rev FROM cur_norm cn LIMIT 1),
        0
      )::text AS effective_rev,
      CASE
        WHEN EXISTS (SELECT 1 FROM upd) THEN ${savedBlocksSelectSql}
        ELSE COALESCE((SELECT cn.blk::text FROM cur_norm cn LIMIT 1), '{}'::text)
      END AS effective_blocks;
  `;

  // CAS-protected update (`c.current_rev = expectedRevision`) is safe to retry on transient 502/503/504
  const res = await getRunner(sqlRunner)(sql, false, {
    retryTransient5xx: true,
    ...sqlOptions,
  });
  if (res.rows.length === 0) {
    return { status: 'not_found' };
  }

  const map: Record<string, string | null> = {};
  res.columns.forEach((col, idx) => {
    map[col] = res.rows[0][idx];
  });

  const found = map.project_found === 't' || map.project_found === 'true';
  if (!found) {
    return { status: 'not_found' };
  }

  const didUpdate = map.did_update === 't' || map.did_update === 'true';
  const effectiveRev = Number(map.effective_rev || '0') || 0;
  const effectiveBlocks = parseJsonObjectSafe(map.effective_blocks);

  if (!didUpdate) {
    return {
      status: 'conflict',
      currentRevision: effectiveRev,
      latestBlocksJson: effectiveBlocks,
    };
  }

  return {
    status: 'saved',
    revision: effectiveRev,
    blocksJson: effectiveBlocks,
  };
}

export async function readProjectBlocksWithRevision(
  projectId: string,
  sqlRunner?: SqlRunnerFn
): Promise<{ revision: number; blocksJson: Record<string, any> } | null> {
  const projUuidExpr = assertValidUuid(projectId);
  const sql = `
    SELECT blocks_json::text AS blocks_json
    FROM "Voice_Studio"."projects"
    WHERE id = ${projUuidExpr}
    LIMIT 1;
  `;
  const res = await getRunner(sqlRunner)(sql, true);
  if (res.rows.length === 0) return null;
  const blocksJson = parseJsonObjectSafe(res.rows[0][0]);
  return {
    revision: extractTimelineRevision(blocksJson),
    blocksJson,
  };
}

export interface ProjectPartialBlocksPatch {
  aiMetadata?: Partial<ProjectAIMetadata>;
  assetRegistryEntry?: {
    contentHash: string;
    entry: Record<string, any>;
  };
  aiDirectorJobs?: any[];
  appendArtifact?: Record<string, any>;
  artifactStatusUpdate?: {
    artifactId: string;
    status: string;
    updatedAt?: string;
  };
  currentSelections?: Record<string, any>;
  currentWorkflow?: Record<string, any>;
  appendUsageEvent?: Record<string, any>;
  appendActivity?: Record<string, any>;
  workflow?: Record<string, any>;
  transcript?: Record<string, any>;
  rewriteStatusUpdate?: {
    rewriteId: string;
    status: string;
    approvedAt?: string;
  };
  ensureProjectDataEnvelope?: {
    activePresetId?: string;
  };
}

/**
 * Atomically merges partial non-timeline paths into `projects.blocks_json` under
 * `pg_advisory_xact_lock` + `SELECT ... FOR UPDATE`, strictly preserving `layers`,
 * `scenes`, `assetSlots`, `styleTokens`, `timelineRevision`, and sibling metadata.
 */
export async function mergeProjectPartialBlocksAtomic(params: {
  projectId: string;
  patch: ProjectPartialBlocksPatch;
  sqlRunner?: SqlRunnerFn;
  sqlOptions?: SqlRunnerOptions;
}): Promise<{ updated: boolean; revision: number; blocksJson: Record<string, any> | null }> {
  const { projectId, patch, sqlRunner, sqlOptions } = params;
  const projUuidExpr = assertValidUuid(projectId);

  const compactedPatchMeta =
    patch.aiMetadata && typeof patch.aiMetadata === 'object'
      ? compactProjectAiMetadataForPersistence(patch.aiMetadata as ProjectAIMetadata) || {}
      : {};

  const combinedAiPatch: Record<string, any> = {
    ...compactedPatchMeta,
  };
  if (patch.assetRegistryEntry?.contentHash && patch.assetRegistryEntry.entry) {
    const cleanHash = patch.assetRegistryEntry.contentHash.trim().toLowerCase();
    combinedAiPatch.projectAssetRegistry = {
      ...(combinedAiPatch.projectAssetRegistry &&
      typeof combinedAiPatch.projectAssetRegistry === 'object'
        ? combinedAiPatch.projectAssetRegistry
        : {}),
      [cleanHash]: patch.assetRegistryEntry.entry,
    };
  }

  const hasAiPatch = Object.keys(combinedAiPatch).length > 0;
  const aiPatchExpr = sqlJsonbExpr(combinedAiPatch);
  const mergedMetaSql = buildDeepMergedMetaSqlExpr('base_meta.meta', 'base_meta.patch_meta', false);

  let blkTransformExpr = 'base_meta.blk';

  // Optional envelope initialization ONLY when `blocks_json` has no `layers` yet (brand-new projects)
  if (patch.ensureProjectDataEnvelope) {
    const fallbackEnvelope = {
      version: 2,
      kind: 'projectData',
      schemaRevision: '2.1',
      timelineRevision: 0,
      layers: [
        {
          id: 'visual-layer-0',
          type: 'visual',
          order: 0,
          name: 'Video 1',
          isLocked: false,
          isVisible: true,
          clips: [],
        },
      ],
      settings: {
        activePresetId: patch.ensureProjectDataEnvelope.activePresetId || 'youtube',
      },
    };
    const envExpr = sqlJsonbExpr(fallbackEnvelope);
    blkTransformExpr = `
      CASE
        WHEN (${blkTransformExpr} ? 'layers') AND jsonb_typeof(${blkTransformExpr}->'layers') = 'array'
        THEN ${blkTransformExpr}
        ELSE (${envExpr} || ${blkTransformExpr})
      END
    `;
  }

  if (hasAiPatch) {
    blkTransformExpr = `jsonb_set(${blkTransformExpr}, '{aiMetadata}', ${mergedMetaSql}, true)`;
  }

  if (patch.aiDirectorJobs !== undefined) {
    blkTransformExpr = `jsonb_set(${blkTransformExpr}, '{aiDirectorJobs}', ${sqlJsonbExpr(patch.aiDirectorJobs)}, true)`;
  }

  if (patch.appendArtifact) {
    const artExpr = sqlJsonbExpr([patch.appendArtifact]);
    blkTransformExpr = `
      jsonb_set(
        ${blkTransformExpr},
        '{aiArtifacts}',
        (CASE WHEN jsonb_typeof((${blkTransformExpr})->'aiArtifacts') = 'array' THEN (${blkTransformExpr})->'aiArtifacts' ELSE '[]'::jsonb END) || ${artExpr},
        true
      )
    `;
  }

  if (patch.artifactStatusUpdate?.artifactId) {
    const targetIdExpr = sqlTextExpr(patch.artifactStatusUpdate.artifactId);
    const statusPatchExpr = sqlJsonbExpr({
      status: patch.artifactStatusUpdate.status,
      updatedAt: patch.artifactStatusUpdate.updatedAt || new Date().toISOString(),
    });
    blkTransformExpr = `
      CASE
        WHEN jsonb_typeof((${blkTransformExpr})->'aiArtifacts') = 'array'
        THEN jsonb_set(
          ${blkTransformExpr},
          '{aiArtifacts}',
          COALESCE(
            (
              SELECT jsonb_agg(
                CASE
                  WHEN elem->>'id' = ${targetIdExpr} THEN elem || ${statusPatchExpr}
                  ELSE elem
                END
              )
              FROM jsonb_array_elements((${blkTransformExpr})->'aiArtifacts') AS elem
            ),
            '[]'::jsonb
          ),
          true
        )
        ELSE ${blkTransformExpr}
      END
    `;
  }

  if (patch.currentSelections && Object.keys(patch.currentSelections).length > 0) {
    const selExpr = sqlJsonbExpr(patch.currentSelections);
    blkTransformExpr = `
      jsonb_set(
        ${blkTransformExpr},
        '{currentSelections}',
        (CASE WHEN jsonb_typeof((${blkTransformExpr})->'currentSelections') = 'object' THEN (${blkTransformExpr})->'currentSelections' ELSE '{}'::jsonb END) || ${selExpr},
        true
      )
    `;
  }

  if (patch.currentWorkflow && Object.keys(patch.currentWorkflow).length > 0) {
    const wfExpr = sqlJsonbExpr(patch.currentWorkflow);
    blkTransformExpr = `
      jsonb_set(
        ${blkTransformExpr},
        '{currentWorkflow}',
        (CASE WHEN jsonb_typeof((${blkTransformExpr})->'currentWorkflow') = 'object' THEN (${blkTransformExpr})->'currentWorkflow' ELSE '{}'::jsonb END) || ${wfExpr},
        true
      )
    `;
  }

  if (patch.appendUsageEvent) {
    const evExpr = sqlJsonbExpr([patch.appendUsageEvent]);
    blkTransformExpr = `
      jsonb_set(
        ${blkTransformExpr},
        '{aiUsageEvents}',
        ${evExpr} || (CASE WHEN jsonb_typeof((${blkTransformExpr})->'aiUsageEvents') = 'array' THEN (${blkTransformExpr})->'aiUsageEvents' ELSE '[]'::jsonb END),
        true
      )
    `;
  }

  if (patch.appendActivity) {
    const actExpr = sqlJsonbExpr([patch.appendActivity]);
    blkTransformExpr = `
      jsonb_set(
        ${blkTransformExpr},
        '{projectActivity}',
        ${actExpr} || (CASE WHEN jsonb_typeof((${blkTransformExpr})->'projectActivity') = 'array' THEN (${blkTransformExpr})->'projectActivity' ELSE '[]'::jsonb END),
        true
      )
    `;
  }

  if (patch.workflow && Object.keys(patch.workflow).length > 0) {
    blkTransformExpr = `jsonb_set(${blkTransformExpr}, '{workflow}', ${sqlJsonbExpr(patch.workflow)}, true)`;
  }

  if (patch.transcript && Object.keys(patch.transcript).length > 0) {
    blkTransformExpr = `jsonb_set(${blkTransformExpr}, '{transcript}', ${sqlJsonbExpr(patch.transcript)}, true)`;
  }

  if (patch.rewriteStatusUpdate?.rewriteId) {
    const rwIdExpr = sqlTextExpr(patch.rewriteStatusUpdate.rewriteId);
    const rwPatchExpr = sqlJsonbExpr({
      status: patch.rewriteStatusUpdate.status,
      ...(patch.rewriteStatusUpdate.approvedAt
        ? { approvedAt: patch.rewriteStatusUpdate.approvedAt }
        : {}),
    });
    blkTransformExpr = `
      CASE
        WHEN jsonb_typeof((${blkTransformExpr})->'aiRewrites') = 'array'
        THEN jsonb_set(
          ${blkTransformExpr},
          '{aiRewrites}',
          COALESCE(
            (
              SELECT jsonb_agg(
                CASE
                  WHEN elem->>'id' = ${rwIdExpr} THEN elem || ${rwPatchExpr}
                  ELSE elem
                END
              )
              FROM jsonb_array_elements((${blkTransformExpr})->'aiRewrites') AS elem
            ),
            '[]'::jsonb
          ),
          true
        )
        ELSE ${blkTransformExpr}
      END
    `;
  }

  const sql = `
    WITH lock_guard AS (
      SELECT pg_advisory_xact_lock(hashtext((${projUuidExpr})::text)) AS locked
    ),
    cur AS (
      SELECT
        p.id,
        CASE
          WHEN p.blocks_json IS NOT NULL AND jsonb_typeof(p.blocks_json) = 'object'
          THEN p.blocks_json
          ELSE '{}'::jsonb
        END AS blk
      FROM "Voice_Studio"."projects" p
      CROSS JOIN lock_guard
      WHERE p.id = ${projUuidExpr}
      FOR UPDATE OF p
    ),
    base_meta AS (
      SELECT
        cur.id,
        cur.blk,
        CASE
          WHEN (cur.blk->'aiMetadata') IS NOT NULL AND jsonb_typeof(cur.blk->'aiMetadata') = 'object'
          THEN cur.blk->'aiMetadata'
          ELSE '{}'::jsonb
        END AS meta${hasAiPatch ? `,\n        (${aiPatchExpr}) AS patch_meta` : ''}
      FROM cur
    ),
    next_state AS (
      SELECT
        base_meta.id,
        (${blkTransformExpr}) AS next_blk
      FROM base_meta
    )
    UPDATE "Voice_Studio"."projects" p
       SET blocks_json = ns.next_blk
      FROM next_state ns
     WHERE p.id = ns.id
    RETURNING p.id::text AS id, p.blocks_json::text AS blocks_json;
  `;

  // Non-idempotent array appends (`appendArtifact`, `appendUsageEvent`, `appendActivity`)
  // MUST NOT be retried on post-connect 502/503/504 without external idempotency keys.
  const hasNonIdempotentAppend = Boolean(
    patch.appendArtifact || patch.appendUsageEvent || patch.appendActivity
  );

  const res = await getRunner(sqlRunner)(sql, false, {
    retryTransient5xx: !hasNonIdempotentAppend,
    ...sqlOptions,
  });
  if (res.rows.length === 0) {
    return { updated: false, revision: 0, blocksJson: null };
  }

  const blocksJson = parseJsonObjectSafe(res.rows[0][1]);
  return {
    updated: true,
    revision: extractTimelineRevision(blocksJson),
    blocksJson,
  };
}

/**
 * Atomically materializes a server-generated timeline (e.g., Classic AI Director production
 * or newly cloned template) under `pg_advisory_xact_lock` + `FOR UPDATE`, preserving
 * `projectAssetRegistry`, `assetAnalyses`, and sibling properties while incrementing
 * `timelineRevision` so open editor tabs detect the materialized update via CAS.
 */
export async function materializeServerTimelineAtomic(params: {
  projectId: string;
  timelineBlocks: Record<string, any>;
  aiMetadataPatch?: Partial<ProjectAIMetadata>;
  sqlRunner?: SqlRunnerFn;
}): Promise<{ updated: boolean; revision: number; blocksJson: Record<string, any> | null }> {
  const { projectId, timelineBlocks, aiMetadataPatch, sqlRunner } = params;
  const projUuidExpr = assertValidUuid(projectId);
  const timelineOwned = pickTimelineOwnedPayload(timelineBlocks);
  const timelineJsonExpr = sqlJsonbExpr(timelineOwned);

  const rawCombinedMetaPatch: Partial<ProjectAIMetadata> = {
    ...(timelineBlocks.aiMetadata && typeof timelineBlocks.aiMetadata === 'object'
      ? timelineBlocks.aiMetadata
      : {}),
    ...(aiMetadataPatch || {}),
  };
  const combinedMetaPatch =
    compactProjectAiMetadataForPersistence(rawCombinedMetaPatch as ProjectAIMetadata) || {};
  const hasMetaPatch = Object.keys(combinedMetaPatch).length > 0;
  const metaPatchExpr = sqlJsonbExpr(combinedMetaPatch);
  const mergedMetaSql = buildDeepMergedMetaSqlExpr('cn.meta', 'cn.patch_meta', false);

  const sql = `
    WITH lock_guard AS (
      SELECT pg_advisory_xact_lock(hashtext((${projUuidExpr})::text)) AS locked
    ),
    cur AS (
      SELECT
        p.id,
        CASE
          WHEN p.blocks_json IS NOT NULL AND jsonb_typeof(p.blocks_json) = 'object'
          THEN p.blocks_json
          ELSE '{}'::jsonb
        END AS blk
      FROM "Voice_Studio"."projects" p
      CROSS JOIN lock_guard
      WHERE p.id = ${projUuidExpr}
      FOR UPDATE OF p
    ),
    cn AS (
      SELECT
        cur.id,
        cur.blk,
        CASE
          WHEN (cur.blk ? 'timelineRevision') AND jsonb_typeof(cur.blk->'timelineRevision') = 'number'
          THEN (cur.blk->>'timelineRevision')::bigint
          ELSE 0
        END AS current_rev,
        CASE
          WHEN (cur.blk->'aiMetadata') IS NOT NULL AND jsonb_typeof(cur.blk->'aiMetadata') = 'object'
          THEN cur.blk->'aiMetadata'
          ELSE '{}'::jsonb
        END AS meta,
        (${timelineJsonExpr}) AS timeline_owned,
        (${metaPatchExpr}) AS patch_meta
      FROM cur
    ),
    next_state AS (
      SELECT
        cn.id,
        jsonb_set(
          CASE
            WHEN ${hasMetaPatch ? 'TRUE' : 'FALSE'} OR (cn.blk ? 'aiMetadata')
            THEN jsonb_set(
              ((cn.blk - 'scenes' - 'assetSlots' - 'styleTokens' - 'items') || cn.timeline_owned),
              '{aiMetadata}',
              ${mergedMetaSql},
              true
            )
            ELSE ((cn.blk - 'scenes' - 'assetSlots' - 'styleTokens' - 'items') || cn.timeline_owned)
          END,
          '{timelineRevision}',
          to_jsonb(cn.current_rev + 1),
          true
        ) AS next_blk
      FROM cn
    )
    UPDATE "Voice_Studio"."projects" p
       SET blocks_json = ns.next_blk
      FROM next_state ns
     WHERE p.id = ns.id
    RETURNING p.id::text AS id, p.blocks_json::text AS blocks_json;
  `;

  // Unconditional `current_rev + 1` without `expectedRevision` CAS is non-idempotent: do not retry 5xx
  const res = await getRunner(sqlRunner)(sql, false, { retryTransient5xx: false });
  if (res.rows.length === 0) {
    return { updated: false, revision: 0, blocksJson: null };
  }

  const blocksJson = parseJsonObjectSafe(res.rows[0][1]);
  return {
    updated: true,
    revision: extractTimelineRevision(blocksJson),
    blocksJson,
  };
}
