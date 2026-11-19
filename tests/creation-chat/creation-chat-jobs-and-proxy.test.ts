/**
 * Muejam Studio — Creation Chat Proxy, Dynamic Job Steps & Live PostgreSQL Queue Integration Suite
 *
 * Tests (Zero Paid LLM Spend):
 * 1. resolveChatMediaDisplayUrl & parseS3Reference (eliminating private S3 broken images).
 * 2. Dynamic Production Step builder & honest progress calculator (no static steps).
 * 3. Live PostgreSQL (`Voice_Studio.creation_production_jobs`) queue claiming, idempotency,
 *    checkpoint retention across safe retries, and atomic `merge_project_ai_metadata_atomic`.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import { resolveChatMediaDisplayUrl } from '@/lib/creation-chat/chat-helpers';
import { parseS3Reference } from '@/lib/s3-server';
import {
  buildInitialJobSteps,
  computeOverallJobProgress,
} from '@/lib/creation-chat/job-steps';
import {
  claimSpecificCreationJob,
  createOrGetIdempotentCreationJob,
  getCreationJobById,
  mergeProjectAiMetadataAtomic,
  prepareRetryCreationJob,
  readProjectBlocksRawSql,
  requestCreationJobCancellation,
  updateCreationJobProgress,
} from '@/server/creation-chat/creation-jobs-db';

const PLAN_FIXTURE =
  'C:/Users/YOUSSEF/.gemini/antigravity/brain/98f8e40a-0ca4-4898-933d-64b55341c35b/creative-brain-examples/creative_plan_v4_pro_brief_b.json';

async function hasuraSql(sql: string) {
  const url = (process.env.HASURA_GRAPHQL_URL || '').replace(/\/v1\/graphql\/?$/, '/v2/query');
  const secret = process.env.HASURA_ADMIN_SECRET || '';
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql } }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL error (${res.status}): ${text}`);
  return JSON.parse(text);
}

async function runSuite() {
  console.log('======================================================================');
  console.log('Muejam Studio — Proxy, Dynamic Steps & Durable PostgreSQL Queue Tests');
  console.log('======================================================================\n');

  // 1. Proxy & S3 Reference Resolution
  console.log('1. Verifying S3 Proxy Display URL & parseS3Reference...');
  const rawS3 = 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/proj1/brand-logo.png';
  const proxied = resolveChatMediaDisplayUrl(rawS3);
  assert.strictEqual(proxied, `/api/asset-proxy?url=${encodeURIComponent(rawS3)}`);
  assert.strictEqual(resolveChatMediaDisplayUrl(rawS3, 'blob:http://localhost/123'), 'blob:http://localhost/123');
  assert.strictEqual(resolveChatMediaDisplayUrl('/api/audio?key=studio-uploads/a.mp3'), '/api/audio?key=studio-uploads/a.mp3');
  assert.strictEqual(resolveChatMediaDisplayUrl('/images/sample.png'), '/images/sample.png');

  const s3Ref = parseS3Reference(proxied);
  assert.ok(s3Ref, 'parseS3Reference must unwrap /api/asset-proxy?url=...');
  assert.strictEqual(s3Ref.key, 'studio-uploads/proj1/brand-logo.png');
  console.log('  [PASS] Private S3 proxy wrapping & unwrapping verified.\n');

  // 2. Dynamic Production Steps (no static fake steps)
  console.log('2. Verifying Dynamic Job Steps & Honest Progress Calculation...');
  const stepsNoAtt = buildInitialJobSteps('creative_analysis', { hasAttachments: false });
  assert.strictEqual(stepsNoAtt.some((s) => s.key === 'analyzing_attachments'), false);
  assert.strictEqual(stepsNoAtt.length, 3);

  const stepsWithAtt = buildInitialJobSteps('creative_analysis', { hasAttachments: true });
  assert.strictEqual(stepsWithAtt.some((s) => s.key === 'analyzing_attachments'), true);
  assert.strictEqual(stepsWithAtt.length, 4);

  const loadedPlan = JSON.parse(fs.readFileSync(PLAN_FIXTURE, 'utf8')) as CreativeProductionPlan;
  const silentPlan: CreativeProductionPlan = {
    ...loadedPlan,
    scenes: loadedPlan.scenes.map((sc) => ({
      ...sc,
      audioInstructions: {
        ...sc.audioInstructions,
        narration: { ...sc.audioInstructions.narration, hasVoiceover: false, spokenScript: '' },
        soundEffects: [],
      },
    })),
  };

  const silentSteps = buildInitialJobSteps('video_production', { plan: silentPlan });
  assert.strictEqual(silentSteps.some((s) => s.key === 'generating_voiceover'), false);
  assert.strictEqual(silentSteps.some((s) => s.key === 'generating_sfx'), false);
  assert.strictEqual(silentSteps.some((s) => s.key === 'syncing_audio'), false);

  const fullSteps = buildInitialJobSteps('video_production', { plan: loadedPlan });
  assert.strictEqual(fullSteps.some((s) => s.key === 'generating_voiceover'), true);
  assert.strictEqual(fullSteps.some((s) => s.key === 'generating_sfx'), true);
  assert.strictEqual(fullSteps.some((s) => s.key === 'syncing_audio'), true);

  fullSteps[0] = { ...fullSteps[0], status: 'completed', progressPercent: 100 };
  fullSteps[1] = { ...fullSteps[1], status: 'running', progressPercent: 50 };
  const expectedPct = Math.round(((1 + 0.5) / fullSteps.length) * 100);
  assert.strictEqual(computeOverallJobProgress(fullSteps), expectedPct);
  console.log('  [PASS] Dynamic step lists & exact percentage calculations verified.\n');

  // 3. Live PostgreSQL Queue Integration
  if (process.env.HASURA_ADMIN_SECRET && process.env.HASURA_GRAPHQL_URL) {
    console.log('3. Verifying Live PostgreSQL Queue & Atomic Merge...');
    const userRes = await hasuraSql('SELECT id FROM auth.users LIMIT 1;');
    const userId = userRes?.result?.[1]?.[0];
    assert.ok(userId, 'Requires at least 1 row in auth.users for DB test');

    const tempProjRes = await hasuraSql(`
      INSERT INTO "Voice_Studio"."projects" (user_id, name, description, crated_at, blocks_json)
      VALUES ('${userId}'::uuid, 'Queue Integration Temp', 'Temp QA', NOW(), '{"version":"2.0","layers":[{"id":"l1","type":"visual","clips":[]}],"siblingKeep":"intact"}'::jsonb)
      RETURNING id;
    `);
    const projectId = tempProjRes?.result?.[1]?.[0] as string;
    assert.ok(projectId, 'Temp project creation failed');

    try {
      const idemKey = `idem_qa_${Date.now()}`;
      const c1 = await createOrGetIdempotentCreationJob({
        projectId,
        userId,
        jobType: 'creative_analysis',
        idempotencyKey: idemKey,
        steps: stepsWithAtt,
        inputPayload: { brief: 'Test brief persistent queue' },
        currentStepKey: 'understanding_brief',
      });
      assert.strictEqual(c1.deduplicated, false);
      assert.strictEqual(c1.job.status, 'queued');

      // Duplicate submission with same idempotencyKey returns SAME job
      const c2 = await createOrGetIdempotentCreationJob({
        projectId,
        userId,
        jobType: 'creative_analysis',
        idempotencyKey: idemKey,
        steps: stepsWithAtt,
        inputPayload: { brief: 'Test brief persistent queue' },
      });
      assert.strictEqual(c2.deduplicated, true);
      assert.strictEqual(c2.job.id, c1.job.id);

      // Atomic claim acquires lock & sets lease
      const claimed = await claimSpecificCreationJob(c1.job.id, 'test_worker_1', 60);
      assert.ok(claimed && claimed.status === 'running' && claimed.workerId === 'test_worker_1');

      // Save checkpoint + fail -> Retry keeps checkpoint & increments retry_count
      await updateCreationJobProgress(c1.job.id, {
        steps: stepsWithAtt.map((s, idx) => (idx === 0 ? { ...s, status: 'completed' } : s)),
        progressPercent: 25,
        checkpoint: { stage1Done: true },
        status: 'failed',
        errorMessage: 'Simulated transient error',
      });

      const resetSteps = stepsWithAtt.map((s, idx) =>
        idx === 0 ? { ...s, status: 'completed' as const } : { ...s, status: 'pending' as const }
      );
      const retried = await prepareRetryCreationJob(c1.job.id, resetSteps);
      assert.ok(retried);
      assert.strictEqual(retried.status, 'queued');
      assert.strictEqual(retried.retryCount, 1);
      assert.deepStrictEqual(retried.checkpoint, { stage1Done: true });
      assert.strictEqual(retried.steps[0].status, 'completed');

      // Atomic project aiMetadata merge preserves sibling keys & layers
      const mergedOk = await mergeProjectAiMetadataAtomic(projectId, {
        creationChat: {
          version: '1.0',
          stage: 'analyzing',
          activeJobId: c1.job.id,
          attachments: [],
          messages: [
            {
              id: 'm1',
              role: 'user',
              kind: 'brief_submission',
              content: 'Hello from persistent queue',
              createdAt: new Date().toISOString(),
              jobId: c1.job.id,
            },
          ],
        },
      });
      assert.strictEqual(mergedOk, true);
      const blocksAfter = await readProjectBlocksRawSql(projectId);
      assert.strictEqual(blocksAfter?.siblingKeep, 'intact');
      assert.strictEqual(blocksAfter?.layers?.[0]?.id, 'l1');
      assert.strictEqual(blocksAfter?.aiMetadata?.creationChat?.activeJobId, c1.job.id);

      // Cancellation works on queued job immediately
      const cancelled = await requestCreationJobCancellation(c1.job.id);
      assert.strictEqual(cancelled?.status, 'cancelled');
      const reloaded = await getCreationJobById(c1.job.id);
      assert.strictEqual(reloaded?.status, 'cancelled');

      console.log('  [PASS] Live PostgreSQL job lifecycle, idempotency, retry checkpoint & atomic merge verified.\n');
    } finally {
      await hasuraSql(`DELETE FROM "Voice_Studio"."projects" WHERE id = '${projectId}'::uuid;`);
    }
  } else {
    console.log('3. [SKIPPED] DB environment vars unavailable.');
  }

  console.log('======================================================================');
  console.log('ALL PROXY, STEP, AND DURABLE QUEUE INTEGRATION TESTS PASSED');
  console.log('======================================================================');
}

runSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});
