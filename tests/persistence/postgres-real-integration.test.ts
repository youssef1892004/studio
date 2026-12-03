import assert from 'assert';
import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';
import { v4 as uuidv4 } from 'uuid';
import {
  saveTimelineWithCasAtomic,
  mergeProjectPartialBlocksAtomic,
  readProjectBlocksWithRevision,
  type SqlRunnerFn,
  type SqlTupleResult,
} from '@/server/project/project-blocks-persistence';
import {
  claimUploadCompletionSession,
  finalizeUploadCompletionAtomically,
} from '@/server/storage/upload-completion-lease';
import { structureTimelineData } from '@/lib/timeline-adapters';
import { parseTimelineFromBlocksJson } from '@/components/studio/studio-page/utils/projectLoading';
import type { TimelineItem, TimelineLayer } from '@/lib/types';

/**
 * Real PostgreSQL Concurrency & Lease-Fencing Integration Test Suite
 *
 * Executes actual PostgreSQL `pg_advisory_xact_lock`, `SELECT ... FOR UPDATE`, JSONB merges,
 * CAS revision increments, transaction rollbacks, and `upload-completion-lease` fencing
 * across separate dedicated HTTP/TCP connections (`keepAlive: false`).
 *
 * SAFETY GUARD: Refuses to run unless `TEST_HASURA_GRAPHQL_URL` (pointing to an isolated test
 * Hasura + PostgreSQL environment, e.g. `http://localhost:8080/v1/graphql`) and
 * `TEST_HASURA_ADMIN_SECRET` are provided, and explicitly blocks `graphql.muejam.com`.
 */

const TEST_GQL_URL = (process.env.TEST_HASURA_GRAPHQL_URL || '').trim();
const TEST_ADMIN_SECRET = (process.env.TEST_HASURA_ADMIN_SECRET || '').trim();

function assertSafeTestDatabaseTarget(): { sqlUrl: string; adminSecret: string } {
  if (!TEST_GQL_URL || !TEST_ADMIN_SECRET) {
    console.error(
      [
        '[BLOCKED] Dedicated test PostgreSQL/Hasura environment is not configured.',
        'Refusing to execute destructive concurrency tests against production.',
        '',
        'To run this suite against a dedicated local Docker test environment:',
        '  1. docker network create muejam-pg-test',
        '  2. docker run -d --name muejam-test-pg --network muejam-pg-test -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:16-alpine',
        '  3. docker run -d --name muejam-test-hasura --network muejam-pg-test -p 18080:8080 \\',
        '       -e HASURA_GRAPHQL_DATABASE_URL=postgres://postgres:postgres@muejam-test-pg:5432/postgres \\',
        '       -e HASURA_GRAPHQL_ENABLE_CONSOLE=false \\',
        '       -e HASURA_GRAPHQL_ADMIN_SECRET=testsecret \\',
        '       hasura/graphql-engine:v2.36.0',
        '  4. Set TEST_HASURA_GRAPHQL_URL=http://127.0.0.1:18080/v1/graphql and TEST_HASURA_ADMIN_SECRET=testsecret',
        '  5. node tests/persistence/run-postgres-integration-test.js',
      ].join('\n')
    );
    process.exit(2);
  }

  const parsed = new URL(TEST_GQL_URL);
  if (
    parsed.hostname.toLowerCase().includes('muejam.com') &&
    process.env.ALLOW_REMOTE_TEST_DB !== 'I_CONFIRM_DEDICATED_TEST_DB'
  ) {
    throw new Error(
      `Refusing to run integration tests against production host "${parsed.hostname}". Use a local/isolated test instance.`
    );
  }

  // Point upload-completion-lease.ts at the dedicated test Hasura instance
  process.env.HASURA_GRAPHQL_URL = TEST_GQL_URL;
  process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL = TEST_GQL_URL;
  process.env.HASURA_ADMIN_SECRET = TEST_ADMIN_SECRET;

  return {
    sqlUrl: TEST_GQL_URL.replace(/\/v1\/graphql\/?$/, '/v2/query'),
    adminSecret: TEST_ADMIN_SECRET,
  };
}

/**
 * Creates a dedicated non-pooled SQL runner (`keepAlive: false`) so every concurrent call
 * opens a distinct HTTP connection -> distinct PostgreSQL backend session in Hasura's pool.
 */
function createSeparateConnectionRunner(sqlUrl: string, adminSecret: string): SqlRunnerFn {
  return async (sql: string, readOnly: boolean = false): Promise<SqlTupleResult> => {
    const parsed = new URL(sqlUrl);
    const isHttps = parsed.protocol === 'https:';
    const transport = isHttps ? https : http;
    const isolatedAgent = isHttps
      ? new https.Agent({ keepAlive: false })
      : new http.Agent({ keepAlive: false });

    const body = JSON.stringify({
      type: 'run_sql',
      args: {
        source: 'default',
        read_only: readOnly,
        sql,
      },
    });

    const rawText = await new Promise<string>((resolve, reject) => {
      const req = transport.request(
        {
          hostname: parsed.hostname,
          port: parsed.port || (isHttps ? 443 : 80),
          path: parsed.pathname + parsed.search,
          method: 'POST',
          agent: isolatedAgent,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
            Connection: 'close',
            'x-hasura-admin-secret': adminSecret,
          },
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            if ((res.statusCode || 500) >= 400) {
              reject(new Error(`SQL HTTP ${res.statusCode}: ${data.slice(0, 400)}`));
            } else {
              resolve(data);
            }
          });
        }
      );
      req.on('error', reject);
      req.end(body);
    });

    const json = JSON.parse(rawText);
    const result: (string | null)[][] = json?.result || [];
    if (result.length === 0) return { columns: [], rows: [] };
    return {
      columns: (result[0] || []).map((c) => String(c ?? '')),
      rows: result.slice(1),
    };
  };
}

function makeClip(id: string, start: number, url: string): TimelineItem {
  return {
    id,
    type: 'video',
    start,
    duration: 4,
    content: url,
    url,
    layerIndex: 0,
    layerId: 'visual-layer-0',
    transform: { x: 50, y: 50, scale: 1, rotation: 0 },
    opacity: 1,
    visible: true,
  };
}

const DEFAULT_LAYERS: TimelineLayer[] = [
  {
    id: 'visual-layer-0',
    type: 'visual',
    order: 0,
    name: 'Video 1',
    isLocked: false,
    isVisible: true,
    clips: [],
  },
];

async function bootstrapIsolatedSchema(runSql: SqlRunnerFn) {
  await runSql(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
    CREATE SCHEMA IF NOT EXISTS "Voice_Studio";

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."projects" (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID,
      name TEXT,
      description TEXT,
      crated_at TIMESTAMPTZ DEFAULT NOW(),
      blocks_json JSONB,
      "book_URL" TEXT
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."Asset" (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id UUID,
      image_url JSONB,
      video_url JSONB,
      voice_url JSONB
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."creative_plan_requests" (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      idempotency_key TEXT NOT NULL UNIQUE,
      request_fingerprint TEXT NOT NULL,
      user_id UUID NOT NULL,
      project_id UUID NULL,
      status TEXT NOT NULL DEFAULT 'running',
      revision_number INTEGER NOT NULL DEFAULT 1,
      is_explicit_regeneration BOOLEAN NOT NULL DEFAULT FALSE,
      plan_json JSONB NULL,
      validation_json JSONB NULL,
      telemetry_json JSONB NULL,
      error_code TEXT NULL,
      error_message TEXT NULL,
      lease_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 seconds'),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ NULL
    );

    ALTER TABLE "Voice_Studio"."creative_plan_requests"
      ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ NULL;
  `);
}

async function main() {
  const { sqlUrl, adminSecret } = assertSafeTestDatabaseTarget();
  const connA = createSeparateConnectionRunner(sqlUrl, adminSecret);
  const connB = createSeparateConnectionRunner(sqlUrl, adminSecret);

  await bootstrapIsolatedSchema(connA);

  const infoRes = await connA(
    `SELECT version(), current_database(), COALESCE(inet_server_addr()::text, 'local'), COALESCE(inet_server_port()::text, '5432');`,
    true
  );
  console.log(
    `[Setup] PG Version: ${infoRes.rows[0]?.[0]} | DB: ${infoRes.rows[0]?.[1]} | Server: ${infoRes.rows[0]?.[2]}:${infoRes.rows[0]?.[3]}`
  );

  // Confirm parallel connections hit distinct PostgreSQL backend sessions concurrently
  const [pidResA, pidResB] = await Promise.all([
    connA('SELECT pg_backend_pid(), pg_sleep(0.25);'),
    connB('SELECT pg_backend_pid(), pg_sleep(0.25);'),
  ]);
  const pidA = pidResA.rows[0]?.[0];
  const pidB = pidResB.rows[0]?.[0];
  console.log(`[Setup] Verified distinct concurrent PostgreSQL backend PIDs: ${pidA} vs ${pidB}`);
  assert(pidA && pidB && pidA !== pidB, `Expected two distinct PostgreSQL backend PIDs, got ${pidA} and ${pidB}`);

  const projectId = uuidv4();
  const testUserId = uuidv4();
  const leaseSessionId = uuidv4();

  try {
    await connA(`
      INSERT INTO "Voice_Studio"."projects" (id, user_id, name, blocks_json)
      VALUES ('${projectId}'::uuid, '${testUserId}'::uuid, 'PG Concurrency Test', NULL);
    `);

    // -----------------------------------------------------------------------
    // 1 & 2. Two concurrent Timeline saves at expectedRevision=0 + stale rejection
    // -----------------------------------------------------------------------
    const tA = structureTimelineData([makeClip('clip-A', 0, 'https://s3.example/a.mp4')], 1, 'youtube', DEFAULT_LAYERS);
    const tB = structureTimelineData([makeClip('clip-B', 0, 'https://s3.example/b.mp4')], 1, 'youtube', DEFAULT_LAYERS);

    const [cas1, cas2] = await Promise.all([
      saveTimelineWithCasAtomic({ projectId, expectedRevision: 0, timelineBlocks: tA, sqlRunner: connA }),
      saveTimelineWithCasAtomic({ projectId, expectedRevision: 0, timelineBlocks: tB, sqlRunner: connB }),
    ]);

    const outcomes = [cas1.status, cas2.status].sort();
    assert.deepStrictEqual(outcomes, ['conflict', 'saved'], 'Exactly one save must commit and one must conflict');

    const winnerClipId = cas1.status === 'saved' ? 'clip-A' : 'clip-B';
    const staleRetry = await saveTimelineWithCasAtomic({
      projectId,
      expectedRevision: 0,
      timelineBlocks: structureTimelineData([makeClip('stale-overwrite', 0, 'x')], 1, 'youtube', DEFAULT_LAYERS),
      sqlRunner: connB,
    });
    assert.strictEqual(staleRetry.status, 'conflict');
    const afterRace = await readProjectBlocksWithRevision(projectId, connA);
    assert.strictEqual(afterRace?.revision, 1);
    assert.strictEqual(afterRace?.blocksJson.layers[0].clips[0].id, winnerClipId);
    console.log('[PASS 1 & 2] Real PG CAS: 1 saved (rev=1), 1 conflict, stale retry blocked');

    // -----------------------------------------------------------------------
    // 3. Timeline save concurrent with AI metadata merge preserves both
    // -----------------------------------------------------------------------
    const t2Clips = structureTimelineData(
      [makeClip(winnerClipId, 0, 'https://s3.example/a.mp4'), makeClip('clip-2', 4, 'https://s3.example/2.mp4')],
      1,
      'youtube',
      DEFAULT_LAYERS
    );
    const [cas3, meta3] = await Promise.all([
      saveTimelineWithCasAtomic({ projectId, expectedRevision: 1, timelineBlocks: t2Clips, sqlRunner: connA }),
      mergeProjectPartialBlocksAtomic({
        projectId,
        patch: { aiMetadata: { creativeDirection: 'Documentary Neon' } },
        sqlRunner: connB,
      }),
    ]);
    assert.strictEqual(cas3.status, 'saved');
    assert.strictEqual(meta3.updated, true);
    const snap3 = await readProjectBlocksWithRevision(projectId, connA);
    assert.strictEqual(snap3?.revision, 2);
    assert.strictEqual(snap3?.blocksJson.layers[0].clips.length, 2);
    assert.strictEqual(snap3?.blocksJson.aiMetadata.creativeDirection, 'Documentary Neon');
    console.log('[PASS 3] Real PG concurrent Timeline save + AI metadata merge preserved both');

    // -----------------------------------------------------------------------
    // 4. Timeline save concurrent with asset registry update preserves both
    // -----------------------------------------------------------------------
    const t3Clips = structureTimelineData(
      [
        makeClip(winnerClipId, 0, 'https://s3.example/a.mp4'),
        makeClip('clip-2', 4, 'https://s3.example/2.mp4'),
        makeClip('clip-3', 8, 'https://s3.example/3.mp4'),
      ],
      1,
      'youtube',
      DEFAULT_LAYERS
    );
    const [cas4, reg4] = await Promise.all([
      saveTimelineWithCasAtomic({ projectId, expectedRevision: 2, timelineBlocks: t3Clips, sqlRunner: connA }),
      mergeProjectPartialBlocksAtomic({
        projectId,
        patch: {
          assetRegistryEntry: {
            contentHash: 'abcd1234',
            entry: { contentHash: 'abcd1234', assetId: 'asset-reg-1', key: 'studio-uploads/test.mp4' },
          },
        },
        sqlRunner: connB,
      }),
    ]);
    assert.strictEqual(cas4.status, 'saved');
    assert.strictEqual(reg4.updated, true);
    const snap4 = await readProjectBlocksWithRevision(projectId, connA);
    assert.strictEqual(snap4?.revision, 3);
    assert.strictEqual(snap4?.blocksJson.layers[0].clips.length, 3);
    assert.strictEqual(snap4?.blocksJson.aiMetadata.projectAssetRegistry.abcd1234.assetId, 'asset-reg-1');
    console.log('[PASS 4] Real PG concurrent Timeline save + asset registry update preserved both');

    // -----------------------------------------------------------------------
    // 5. Two concurrent metadata merges preserve both patches without bumping timelineRevision
    // -----------------------------------------------------------------------
    const [mA, mB] = await Promise.all([
      mergeProjectPartialBlocksAtomic({
        projectId,
        patch: {
          aiMetadata: {
            excludedAssetIds: ['ex-1'],
            assetAnalyses: { a1: { assetId: 'a1', status: 'completed', summary: 'One' } as any },
          },
        },
        sqlRunner: connA,
      }),
      mergeProjectPartialBlocksAtomic({
        projectId,
        patch: {
          aiMetadata: {
            generationPrompt: 'Prompt Two',
            assetAnalyses: { a2: { assetId: 'a2', status: 'completed', summary: 'Two' } as any },
          },
        },
        sqlRunner: connB,
      }),
    ]);
    assert.strictEqual(mA.updated, true);
    assert.strictEqual(mB.updated, true);
    const snap5 = await readProjectBlocksWithRevision(projectId, connA);
    assert.strictEqual(snap5?.revision, 3, 'Metadata merges must not increment timelineRevision');
    assert.deepStrictEqual(snap5?.blocksJson.aiMetadata.excludedAssetIds, ['ex-1']);
    assert.strictEqual(snap5?.blocksJson.aiMetadata.generationPrompt, 'Prompt Two');
    assert(snap5?.blocksJson.aiMetadata.assetAnalyses.a1 && snap5?.blocksJson.aiMetadata.assetAnalyses.a2);
    console.log('[PASS 5] Real PG concurrent metadata merges preserved both patches');

    // -----------------------------------------------------------------------
    // 6. Real PostgreSQL transaction failure rolls back all related changes
    // -----------------------------------------------------------------------
    const beforeRollback = await readProjectBlocksWithRevision(projectId, connA);
    let txThrew = false;
    try {
      await connA(`
        BEGIN;
        UPDATE "Voice_Studio"."projects"
           SET blocks_json = '{"corrupted": true}'::jsonb
         WHERE id = '${projectId}'::uuid;
        SELECT 1 / 0;
        COMMIT;
      `);
    } catch {
      txThrew = true;
    }
    assert.strictEqual(txThrew, true, 'Division by zero must abort transaction');
    const afterRollback = await readProjectBlocksWithRevision(projectId, connA);
    assert.deepStrictEqual(afterRollback, beforeRollback, 'Aborted PG transaction must roll back UPDATE');
    console.log('[PASS 6] Real PG transaction failure rolled back all changes');

    // -----------------------------------------------------------------------
    // 7. Stale upload-completion lease owner cannot finalize after lease takeover
    // -----------------------------------------------------------------------
    const owner1 = await claimUploadCompletionSession({
      sessionId: leaseSessionId,
      userId: testUserId,
      projectId,
    });
    assert.strictEqual(owner1.isOwner, true);

    // Expire Owner 1's lease and let Owner 2 reclaim
    await connA(`
      UPDATE "Voice_Studio"."creative_plan_requests"
         SET lease_expires_at = NOW() - INTERVAL '10 seconds'
       WHERE idempotency_key = 'upload_complete_v1:${leaseSessionId}';
    `);
    const owner2 = await claimUploadCompletionSession({
      sessionId: leaseSessionId,
      userId: testUserId,
      projectId,
    });
    assert.strictEqual(owner2.isOwner, true);
    assert.notStrictEqual(owner1.ownerId, owner2.ownerId);

    // Stale Owner 1 attempts atomic finalization -> MUST be rejected (`committed: false`)
    const staleFinalize = await finalizeUploadCompletionAtomically({
      idempotencyKey: owner1.idempotencyKey,
      ownerId: owner1.ownerId,
      flow: 'upload',
      authenticatedUserId: testUserId,
      projectId,
      isProjectScopedDb: true,
      mediaCategory: 'video',
      verifiedSha256: 'f'.repeat(64),
      fallbackAssetId: uuidv4(),
      effectiveKey: `studio-uploads/${projectId}/stale.mp4`,
      effectiveS3Url: `https://s3.example/voicestudio/studio-uploads/${projectId}/stale.mp4`,
      finalS3Url: `https://s3.example/voicestudio/studio-uploads/${projectId}/stale.mp4`,
      previewUrl: '/api/asset-proxy?url=stale',
      fileName: 'stale.mp4',
      mimeType: 'video/mp4',
      expectedSize: 1000,
      finalizedAt: new Date().toISOString(),
      hasMatchedAnalysis: false,
      reusedObjectHint: false,
      reusedAssetIdHint: null,
      reusedCreatedAtHint: null,
      templateResponseBody: { id: 'stale' },
    });
    assert.strictEqual(staleFinalize.committed, false, 'Stale lease owner must be fenced out');

    // Active Owner 2 finalizes -> succeeds
    const validHash = 'e'.repeat(64);
    const activeFinalize = await finalizeUploadCompletionAtomically({
      idempotencyKey: owner2.idempotencyKey,
      ownerId: owner2.ownerId,
      flow: 'upload',
      authenticatedUserId: testUserId,
      projectId,
      isProjectScopedDb: true,
      mediaCategory: 'video',
      verifiedSha256: validHash,
      fallbackAssetId: uuidv4(),
      effectiveKey: `studio-uploads/${projectId}/valid.mp4`,
      effectiveS3Url: `https://s3.example/voicestudio/studio-uploads/${projectId}/valid.mp4`,
      finalS3Url: `https://s3.example/voicestudio/studio-uploads/${projectId}/valid.mp4`,
      previewUrl: '/api/asset-proxy?url=valid',
      fileName: 'valid.mp4',
      mimeType: 'video/mp4',
      expectedSize: 2048,
      finalizedAt: new Date().toISOString(),
      hasMatchedAnalysis: false,
      reusedObjectHint: false,
      reusedAssetIdHint: null,
      reusedCreatedAtHint: null,
      templateResponseBody: { id: 'valid' },
    });
    assert.strictEqual(activeFinalize.committed, true);
    const snapAfterLease = await readProjectBlocksWithRevision(projectId, connA);
    assert.strictEqual(snapAfterLease?.blocksJson.aiMetadata.projectAssetRegistry['f'.repeat(64)], undefined);
    assert(snapAfterLease?.blocksJson.aiMetadata.projectAssetRegistry[validHash]);
    console.log('[PASS 7] Real PG upload-completion lease fencing blocked stale owner and committed active owner');

    // -----------------------------------------------------------------------
    // 8. Undo/Redo revisions remain sequential and consistent (rev 3 -> 4 -> 5 -> 6)
    // -----------------------------------------------------------------------
    const withScene = structureTimelineData([makeClip('clip-u1', 0, 'u1.mp4')], 1, 'youtube', DEFAULT_LAYERS, {
      scenes: [{ id: 'sc-1', name: 'Scene 1', startTime: 0, duration: 4 } as any],
      schemaRevision: '2.1',
    });
    const r4 = await saveTimelineWithCasAtomic({ projectId, expectedRevision: 3, timelineBlocks: withScene, sqlRunner: connA });
    assert.strictEqual(r4.status, 'saved');
    assert.strictEqual(r4.revision, 4);

    const undoScene = structureTimelineData([makeClip('clip-u1', 0, 'u1.mp4')], 1, 'youtube', DEFAULT_LAYERS, {
      scenes: [],
      schemaRevision: '2.1',
    });
    const r5 = await saveTimelineWithCasAtomic({ projectId, expectedRevision: 4, timelineBlocks: undoScene, sqlRunner: connA });
    assert.strictEqual(r5.status, 'saved');
    assert.strictEqual(r5.revision, 5);
    assert.strictEqual(parseTimelineFromBlocksJson(r5.blocksJson).scenes, undefined);

    const r6 = await saveTimelineWithCasAtomic({ projectId, expectedRevision: 5, timelineBlocks: withScene, sqlRunner: connA });
    assert.strictEqual(r6.status, 'saved');
    assert.strictEqual(r6.revision, 6);
    assert.strictEqual(parseTimelineFromBlocksJson(r6.blocksJson).scenes?.length, 1);
    console.log('[PASS 8] Real PG Undo/Redo sequential revisions (3->4->5->6) verified');

    console.log('\nALL 8 REAL POSTGRESQL INTEGRATION TESTS PASSED.');
  } finally {
    await connA(`
      DELETE FROM "Voice_Studio"."Asset" WHERE project_id = '${projectId}'::uuid;
      DELETE FROM "Voice_Studio"."creative_plan_requests" WHERE idempotency_key = 'upload_complete_v1:${leaseSessionId}';
      DELETE FROM "Voice_Studio"."projects" WHERE id = '${projectId}'::uuid;
    `).catch(() => {});
  }
}

main().catch((err) => {
  console.error('POSTGRES INTEGRATION TEST ERROR:', err);
  process.exit(1);
});
