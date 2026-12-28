import assert from 'assert';
import { NextRequest } from 'next/server';
import { POST as saveTimelinePost } from '@/app/api/project/save-timeline/route';
import { POST as updateBlocksPost } from '@/app/api/projects/update-blocks/route';
import {
  mergeProjectAiMetadataAtomic,
  mergeProjectAssetRegistryEntryAtomic,
} from '@/server/creation-chat/creation-jobs-db';
import {
  setProjectPersistenceSqlRunnerForTests,
  extractTimelineRevision,
  type SqlTupleResult,
} from '@/server/project/project-blocks-persistence';
import { structureTimelineData } from '@/lib/timeline-adapters';
import {
  parseTimelineFromBlocksJson,
  parseConflictReconciliationState,
} from '@/components/studio/studio-page/utils/projectLoading';
import type { TimelineItem, TimelineLayer } from '@/lib/types';

/**
 * In-memory ACID row-locking PostgreSQL JSONB simulator for `"Voice_Studio"."projects"`.
 * Serializes concurrent transactions per `projectId` (mirroring `pg_advisory_xact_lock` + `FOR UPDATE`),
 * decodes the actual base64 SQL parameters produced by `project-blocks-persistence.ts`, and supports
 * deterministic transaction failure injection to verify atomic rollback.
 */
class MockPostgresProjectStore {
  private rows = new Map<string, Record<string, any>>();
  private locks = new Map<string, Promise<void>>();
  public failNextWriteError: string | null = null;

  seedProject(projectId: string, initialBlocksJson: Record<string, any>) {
    this.rows.set(projectId.toLowerCase(), JSON.parse(JSON.stringify(initialBlocksJson)));
  }

  readRaw(projectId: string): Record<string, any> | undefined {
    const val = this.rows.get(projectId.toLowerCase());
    return val ? JSON.parse(JSON.stringify(val)) : undefined;
  }

  private async withProjectRowLock<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
    const key = projectId.toLowerCase();
    const prev = this.locks.get(key) || Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    this.locks.set(
      key,
      prev.then(() => gate)
    );
    await prev;
    // Small async yield while holding the row lock to maximize concurrent contention in Promise.all tests
    await new Promise((r) => setTimeout(r, 5));
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private extractProjectId(sql: string): string {
    const m = sql.match(/'([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'::uuid/i);
    if (!m) throw new Error(`Missing project UUID in SQL: ${sql.slice(0, 120)}`);
    return m[1].toLowerCase();
  }

  private extractBase64JsonLiterals(sql: string): any[] {
    const out: any[] = [];
    const re = /convert_from\(decode\('([A-Za-z0-9+/=]+)', 'base64'\), 'UTF8'\)::jsonb/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(sql)) !== null) {
      const jsonStr = Buffer.from(match[1], 'base64').toString('utf8');
      out.push(JSON.parse(jsonStr));
    }
    return out;
  }

  private deepMergeAiMeta(
    curMetaRaw: any,
    patchMetaRaw: any,
    preferDbRegistryOnCollision: boolean
  ): Record<string, any> {
    const curMeta =
      curMetaRaw && typeof curMetaRaw === 'object' && !Array.isArray(curMetaRaw)
        ? { ...curMetaRaw }
        : {};
    const patchMeta =
      patchMetaRaw && typeof patchMetaRaw === 'object' && !Array.isArray(patchMetaRaw)
        ? { ...patchMetaRaw }
        : {};

    const merged: Record<string, any> = {
      ...curMeta,
      ...patchMeta,
    };

    if (curMeta.assetAnalyses || patchMeta.assetAnalyses) {
      merged.assetAnalyses = {
        ...(curMeta.assetAnalyses && typeof curMeta.assetAnalyses === 'object'
          ? curMeta.assetAnalyses
          : {}),
        ...(patchMeta.assetAnalyses && typeof patchMeta.assetAnalyses === 'object'
          ? patchMeta.assetAnalyses
          : {}),
      };
    }

    if (curMeta.projectAssetRegistry || patchMeta.projectAssetRegistry) {
      const dbReg =
        curMeta.projectAssetRegistry && typeof curMeta.projectAssetRegistry === 'object'
          ? curMeta.projectAssetRegistry
          : {};
      const inReg =
        patchMeta.projectAssetRegistry && typeof patchMeta.projectAssetRegistry === 'object'
          ? patchMeta.projectAssetRegistry
          : {};
      merged.projectAssetRegistry = preferDbRegistryOnCollision
        ? { ...inReg, ...dbReg }
        : { ...dbReg, ...inReg };
    }

    return merged;
  }

  runSql = async (sql: string, readOnly: boolean = false): Promise<SqlTupleResult> => {
    const projectId = this.extractProjectId(sql);

    if (readOnly || (!sql.includes('UPDATE "Voice_Studio"."projects"') && sql.includes('SELECT blocks_json'))) {
      const existing = this.rows.get(projectId);
      if (!existing) return { columns: ['blocks_json'], rows: [] };
      return {
        columns: ['blocks_json'],
        rows: [[JSON.stringify(existing)]],
      };
    }

    return this.withProjectRowLock(projectId, async () => {
      const currentRow = this.rows.get(projectId);
      // Snapshot before transaction so any error leaves previous state 100% intact
      const snapshotBeforeTx = currentRow ? JSON.parse(JSON.stringify(currentRow)) : undefined;

      try {
        if (this.failNextWriteError) {
          const msg = this.failNextWriteError;
          this.failNextWriteError = null;
          throw new Error(msg);
        }

        // Case 1: Optimistic CAS Timeline Save (`saveTimelineWithCasAtomic`)
        if (sql.includes('AS rev_matches')) {
          if (!currentRow) {
            return {
              columns: ['project_found', 'did_update', 'effective_rev', 'effective_blocks'],
              rows: [['f', 'f', '0', '{}']],
            };
          }

          const revMatch = sql.match(/\(c\.current_rev\s*=\s*(-?\d+)\)\s*AS\s*rev_matches/);
          assert(revMatch, 'Expected c.current_rev comparison in CAS SQL');
          const expectedRev = Number(revMatch[1]);
          const currentRev = extractTimelineRevision(currentRow);

          if (currentRev !== expectedRev) {
            return {
              columns: ['project_found', 'did_update', 'effective_rev', 'effective_blocks'],
              rows: [['t', 'f', String(currentRev), JSON.stringify(currentRow)]],
            };
          }

          const jsonArgs = this.extractBase64JsonLiterals(sql);
          // cur_norm binds timeline_owned and patch_meta once each
          const timelineOwned =
            jsonArgs.find((j) => j && j.kind === 'projectData' && Array.isArray(j.layers)) || {};
          const aiDelta =
            jsonArgs.find((j) => !j || j.kind !== 'projectData' || !Array.isArray(j.layers)) || {};

          const baseWithoutTransient = { ...currentRow };
          delete baseWithoutTransient.scenes;
          delete baseWithoutTransient.assetSlots;
          delete baseWithoutTransient.styleTokens;
          delete baseWithoutTransient.items;

          const nextBlk: Record<string, any> = {
            ...baseWithoutTransient,
            ...timelineOwned,
          };

          if (Object.keys(aiDelta).length > 0 || currentRow.aiMetadata !== undefined) {
            nextBlk.aiMetadata = this.deepMergeAiMeta(currentRow.aiMetadata, aiDelta, true);
          }

          const newRev = currentRev + 1;
          nextBlk.timelineRevision = newRev;

          this.rows.set(projectId, nextBlk);

          return {
            columns: ['project_found', 'did_update', 'effective_rev', 'effective_blocks'],
            rows: [['t', 't', String(newRev), JSON.stringify(nextBlk)]],
          };
        }

        // Case 2: Partial Atomic Merge (`mergeProjectPartialBlocksAtomic`)
        if (sql.includes('base_meta AS')) {
          if (!currentRow) {
            return { columns: ['id', 'blocks_json'], rows: [] };
          }

          const nextBlk: Record<string, any> = JSON.parse(JSON.stringify(currentRow));
          const jsonArgs = this.extractBase64JsonLiterals(sql);
          let cursor = 0;

          // Note: aiPatchExpr appears 14 times inside buildDeepMergedMetaSqlExpr when hasAiPatch is true
          const hasEnvelope = sql.includes("WHEN (base_meta.blk ? 'layers')");
          if (hasEnvelope) {
            const envObj = jsonArgs[cursor++];
            if (!Array.isArray(nextBlk.layers)) {
              Object.assign(nextBlk, { ...envObj, ...nextBlk });
            }
          }

          if (sql.includes("'{aiMetadata}'")) {
            const aiPatch = jsonArgs[cursor];
            // Advance cursor past all repeated occurrences of the same aiPatch literal
            const serializedPatch = JSON.stringify(aiPatch);
            while (cursor < jsonArgs.length && JSON.stringify(jsonArgs[cursor]) === serializedPatch) {
              cursor++;
            }
            nextBlk.aiMetadata = this.deepMergeAiMeta(nextBlk.aiMetadata, aiPatch, false);
          }

          if (sql.includes("'{aiDirectorJobs}'")) {
            nextBlk.aiDirectorJobs = jsonArgs[cursor++];
          }
          if (sql.includes("'{aiArtifacts}'") && !sql.includes('jsonb_array_elements')) {
            const appended = jsonArgs[cursor++];
            nextBlk.aiArtifacts = [
              ...(Array.isArray(nextBlk.aiArtifacts) ? nextBlk.aiArtifacts : []),
              ...appended,
            ];
          }
          if (sql.includes("'{currentSelections}'")) {
            const sel = jsonArgs[cursor++];
            nextBlk.currentSelections = { ...(nextBlk.currentSelections || {}), ...sel };
          }
          if (sql.includes("'{currentWorkflow}'")) {
            const wf = jsonArgs[cursor++];
            nextBlk.currentWorkflow = { ...(nextBlk.currentWorkflow || {}), ...wf };
          }
          if (sql.includes("'{aiUsageEvents}'")) {
            const ev = jsonArgs[cursor++];
            nextBlk.aiUsageEvents = [...ev, ...(nextBlk.aiUsageEvents || [])];
          }
          if (sql.includes("'{projectActivity}'")) {
            const act = jsonArgs[cursor++];
            nextBlk.projectActivity = [...act, ...(nextBlk.projectActivity || [])];
          }
          if (sql.includes("'{workflow}'")) {
            nextBlk.workflow = jsonArgs[cursor++];
          }
          if (sql.includes("'{transcript}'")) {
            nextBlk.transcript = jsonArgs[cursor++];
          }

          this.rows.set(projectId, nextBlk);
          return {
            columns: ['id', 'blocks_json'],
            rows: [[projectId, JSON.stringify(nextBlk)]],
          };
        }

        throw new Error(`Unsupported SQL in test runner: ${sql.slice(0, 200)}`);
      } catch (txErr) {
        // Atomic PostgreSQL transaction rollback
        if (snapshotBeforeTx) {
          this.rows.set(projectId, snapshotBeforeTx);
        }
        throw txErr;
      }
    });
  };
}

function makeClip(id: string, start: number, content: string): TimelineItem {
  return {
    id,
    type: 'video',
    start,
    duration: 4,
    content,
    url: content,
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

function makeSaveReq(body: Record<string, any>): NextRequest {
  return new NextRequest('http://localhost:3001/api/project/save-timeline', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function runTests() {
  const store = new MockPostgresProjectStore();
  setProjectPersistenceSqlRunnerForTests(store.runSql);

  const PROJECT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

  // Seed initial project at revision 1
  const initialTimeline = structureTimelineData(
    [makeClip('clip-initial', 0, 'https://cdn.example/init.mp4')],
    1,
    'youtube',
    DEFAULT_LAYERS,
    { schemaRevision: '2.1' }
  );
  store.seedProject(PROJECT_ID, {
    ...initialTimeline,
    timelineRevision: 1,
    aiMetadata: {
      generationPrompt: 'Initial prompt',
      projectAssetRegistry: {
        hash_initial: {
          contentHash: 'hash_initial',
          assetId: 'asset-0',
          name: 'init.mp4',
          mimeType: 'video/mp4',
          mediaCategory: 'video',
          sizeBytes: 1024,
          key: 'studio-uploads/proj/init.mp4',
          url: 'https://cdn.example/init.mp4',
          createdAt: '2026-12-01T00:00:00Z',
        },
      },
    },
  });

  // =========================================================================
  // SCENARIO 1 & 2: Two Timeline saves using the same revision -> 1 succeeds (200), 1 fails (409) without overwriting winner
  // =========================================================================
  const blocksClientA = structureTimelineData(
    [makeClip('clip-winner-A', 0, 'https://cdn.example/winner-a.mp4')],
    1,
    'youtube',
    DEFAULT_LAYERS,
    { schemaRevision: '2.1' }
  );
  const blocksClientB = structureTimelineData(
    [makeClip('clip-stale-B', 2, 'https://cdn.example/stale-b.mp4')],
    1,
    'youtube',
    DEFAULT_LAYERS,
    { schemaRevision: '2.1' }
  );

  const [res1, res2] = await Promise.all([
    saveTimelinePost(
      makeSaveReq({
        projectId: PROJECT_ID,
        blocksJson: blocksClientA,
        expectedRevision: 1,
      })
    ),
    saveTimelinePost(
      makeSaveReq({
        projectId: PROJECT_ID,
        blocksJson: blocksClientB,
        expectedRevision: 1,
      })
    ),
  ]);

  const statuses12 = [res1.status, res2.status].sort((a, b) => a - b);
  assert.deepStrictEqual(statuses12, [200, 409], 'Exactly one save must return 200 and the other 409');

  const winnerRes = res1.status === 200 ? res1 : res2;
  const loserRes = res1.status === 409 ? res1 : res2;
  const winnerBody = await winnerRes.json();
  const loserBody = await loserRes.json();

  assert.strictEqual(winnerBody.revision, 2, 'Winner must advance revision from 1 to 2');
  assert.strictEqual(loserBody.code, 'TIMELINE_REVISION_CONFLICT');
  assert.strictEqual(loserBody.currentRevision, 2, '409 response must report latest server revision 2');

  const afterRaceDb = store.readRaw(PROJECT_ID)!;
  assert.strictEqual(afterRaceDb.timelineRevision, 2);
  const savedClipsAfterRace = afterRaceDb.layers[0].clips;
  assert.strictEqual(savedClipsAfterRace.length, 1);
  // First queued request in Promise.all is Client A
  assert.strictEqual(savedClipsAfterRace[0].id, 'clip-winner-A', 'Stale Client B must NOT overwrite Winner A');
  console.log('[PASS Scenarios 1 & 2] Concurrent saves at rev=1 -> exactly one 200 (rev=2), stale save rejected 409 without overwriting winner');

  // =========================================================================
  // SCENARIO 3: Concurrent AI metadata update and Timeline save both preserve their changes
  // =========================================================================
  const blocksWithTwoClips = structureTimelineData(
    [
      makeClip('clip-winner-A', 0, 'https://cdn.example/winner-a.mp4'),
      makeClip('clip-added-concurrent', 4, 'https://cdn.example/second.mp4'),
    ],
    1,
    'youtube',
    DEFAULT_LAYERS,
    { schemaRevision: '2.1' }
  );

  const [aiUpdateOk, timelineRes3] = await Promise.all([
    mergeProjectAiMetadataAtomic(PROJECT_ID, {
      creativeDirection: 'Cinematic golden hour tech documentary',
      assetAnalyses: {
        'asset-ai-1': {
          assetId: 'asset-ai-1',
          assetUrl: 'https://cdn.example/second.mp4',
          assetName: 'second.mp4',
          mediaType: 'video',
          status: 'completed',
          summary: 'Close-up server rack shot',
        } as any,
      },
    }),
    saveTimelinePost(
      makeSaveReq({
        projectId: PROJECT_ID,
        blocksJson: blocksWithTwoClips,
        expectedRevision: 2,
      })
    ),
  ]);

  assert.strictEqual(aiUpdateOk, true);
  assert.strictEqual(timelineRes3.status, 200);
  const dbAfter3 = store.readRaw(PROJECT_ID)!;
  assert.strictEqual(dbAfter3.timelineRevision, 3);
  assert.strictEqual(dbAfter3.layers[0].clips.length, 2, 'Timeline save must preserve both clips');
  assert.strictEqual(
    dbAfter3.aiMetadata.creativeDirection,
    'Cinematic golden hour tech documentary',
    'Concurrent AI metadata update must not be erased by Timeline save'
  );
  assert(dbAfter3.aiMetadata.assetAnalyses['asset-ai-1'], 'Concurrent assetAnalyses entry must be preserved');
  assert(dbAfter3.aiMetadata.projectAssetRegistry['hash_initial'], 'Initial asset registry must remain intact');
  console.log('[PASS Scenario 3] Concurrent AI metadata update + Timeline save preserved both timeline clips and AI metadata');

  // =========================================================================
  // SCENARIO 4: Concurrent asset registry update does not erase concurrent Timeline change (and vice versa)
  // =========================================================================
  const blocksWithThreeClips = structureTimelineData(
    [
      makeClip('clip-winner-A', 0, 'https://cdn.example/winner-a.mp4'),
      makeClip('clip-added-concurrent', 4, 'https://cdn.example/second.mp4'),
      makeClip('clip-third', 8, 'https://cdn.example/third.mp4'),
    ],
    1,
    'youtube',
    DEFAULT_LAYERS,
    { schemaRevision: '2.1' }
  );

  const [regOk, timelineRes4] = await Promise.all([
    mergeProjectAssetRegistryEntryAtomic({
      projectId: PROJECT_ID,
      contentHash: 'sha256_new_upload_999',
      entry: {
        contentHash: 'sha256_new_upload_999',
        assetId: 'asset-999',
        name: 'uploaded.mp4',
        mimeType: 'video/mp4',
        mediaCategory: 'video',
        sizeBytes: 98765,
        key: 'studio-uploads/proj/uploaded.mp4',
        url: 'https://cdn.example/uploaded.mp4',
        createdAt: '2026-12-01T12:00:00Z',
      },
    }),
    saveTimelinePost(
      makeSaveReq({
        projectId: PROJECT_ID,
        blocksJson: blocksWithThreeClips,
        expectedRevision: 3,
      })
    ),
  ]);

  assert.strictEqual(regOk, true);
  assert.strictEqual(timelineRes4.status, 200);
  const dbAfter4 = store.readRaw(PROJECT_ID)!;
  assert.strictEqual(dbAfter4.timelineRevision, 4);
  assert.strictEqual(dbAfter4.layers[0].clips.length, 3, 'Asset registry update must not erase Timeline clip-third');
  assert(
    dbAfter4.aiMetadata.projectAssetRegistry['sha256_new_upload_999'],
    'Timeline save must not erase concurrent projectAssetRegistry entry'
  );
  console.log('[PASS Scenario 4] Concurrent projectAssetRegistry write + Timeline save preserved both 3 clips and new asset entry');

  // =========================================================================
  // SCENARIO 5: Two simultaneous AI metadata updates do not overwrite each other
  // =========================================================================
  const [metaA, metaB] = await Promise.all([
    mergeProjectAiMetadataAtomic(PROJECT_ID, {
      excludedAssetIds: ['excluded-1'],
      assetAnalyses: {
        'analysis-A': { assetId: 'analysis-A', status: 'completed', summary: 'Shot A' } as any,
      },
    }),
    updateBlocksPost(
      new Request('http://localhost:3001/api/projects/update-blocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: PROJECT_ID,
          patch: {
            aiMetadata: {
              voiceSettings: { selectedVoiceId: 'eg_ar_male_1' } as any,
              assetAnalyses: {
                'analysis-B': { assetId: 'analysis-B', status: 'completed', summary: 'Shot B' } as any,
              },
            },
          },
        }),
      })
    ),
  ]);

  assert.strictEqual(metaA, true);
  assert.strictEqual(metaB.status, 200);
  const dbAfter5 = store.readRaw(PROJECT_ID)!;
  assert.deepStrictEqual(dbAfter5.aiMetadata.excludedAssetIds, ['excluded-1']);
  assert.strictEqual(dbAfter5.aiMetadata.voiceSettings.selectedVoiceId, 'eg_ar_male_1');
  assert(dbAfter5.aiMetadata.assetAnalyses['analysis-A'], 'Simultaneous analysis-A must be preserved');
  assert(dbAfter5.aiMetadata.assetAnalyses['analysis-B'], 'Simultaneous analysis-B must be preserved');
  assert.strictEqual(dbAfter5.timelineRevision, 4, 'Partial AI metadata updates must keep timelineRevision=4');
  console.log('[PASS Scenario 5] Two simultaneous AI metadata updates preserved disjoint fields and merged assetAnalyses');

  // =========================================================================
  // SCENARIO 6: Failed transaction leaves previous project state intact
  // =========================================================================
  const beforeFailSnapshot = store.readRaw(PROJECT_ID)!;
  store.failNextWriteError = 'Simulated PostgreSQL serialization / I/O failure';

  const failedRes = await saveTimelinePost(
    makeSaveReq({
      projectId: PROJECT_ID,
      blocksJson: structureTimelineData([makeClip('corrupt-clip', 0, 'x')], 1, 'youtube', DEFAULT_LAYERS),
      expectedRevision: 4,
    })
  );
  assert.strictEqual(failedRes.status, 500, 'Failed DB write must return 500');
  const afterFailSnapshot = store.readRaw(PROJECT_ID)!;
  assert.deepStrictEqual(
    afterFailSnapshot,
    beforeFailSnapshot,
    'Failed transaction must leave previous blocks_json and timelineRevision completely intact'
  );
  console.log('[PASS Scenario 6] Failed DB transaction rolled back cleanly; project state & revision=4 intact');

  // =========================================================================
  // SCENARIO 7: Undo/Redo persists valid Timeline snapshots (with preserved IDs and scene clearing)
  // =========================================================================
  // State S1 (add scene + 2 clips -> rev 5)
  const snapshotS1Items = [
    makeClip('clip-winner-A', 0, 'https://cdn.example/winner-a.mp4'),
    makeClip('clip-s1', 4, 'https://cdn.example/s1.mp4'),
  ];
  const snapshotS1Blocks = structureTimelineData(snapshotS1Items, 1, 'youtube', DEFAULT_LAYERS, {
    scenes: [{ id: 'scene-1', name: 'Intro', startTime: 0, duration: 8 } as any],
    schemaRevision: '2.1',
  });
  const resS1 = await saveTimelinePost(
    makeSaveReq({ projectId: PROJECT_ID, blocksJson: snapshotS1Blocks, expectedRevision: 4 })
  );
  assert.strictEqual(resS1.status, 200);
  assert.strictEqual((await resS1.json()).revision, 5);

  // State S2 (add 3rd clip -> rev 6)
  const snapshotS2Items = [...snapshotS1Items, makeClip('clip-s2', 8, 'https://cdn.example/s2.mp4')];
  const snapshotS2Blocks = structureTimelineData(snapshotS2Items, 1, 'youtube', DEFAULT_LAYERS, {
    scenes: [{ id: 'scene-1', name: 'Intro', startTime: 0, duration: 12 } as any],
    schemaRevision: '2.1',
  });
  const resS2 = await saveTimelinePost(
    makeSaveReq({ projectId: PROJECT_ID, blocksJson: snapshotS2Blocks, expectedRevision: 5 })
  );
  assert.strictEqual(resS2.status, 200);
  assert.strictEqual((await resS2.json()).revision, 6);

  // Undo back to pre-scene 1-clip state (scenes cleared -> rev 7)
  const undoItems = [makeClip('clip-winner-A', 0, 'https://cdn.example/winner-a.mp4')];
  const undoBlocks = structureTimelineData(undoItems, 1, 'youtube', DEFAULT_LAYERS, {
    scenes: [],
    schemaRevision: '2.1',
  });
  const resUndo = await saveTimelinePost(
    makeSaveReq({ projectId: PROJECT_ID, blocksJson: undoBlocks, expectedRevision: 6 })
  );
  assert.strictEqual(resUndo.status, 200);
  assert.strictEqual((await resUndo.json()).revision, 7);
  const parsedAfterUndo = parseTimelineFromBlocksJson(store.readRaw(PROJECT_ID)!);
  assert.strictEqual(parsedAfterUndo.items.length, 1);
  assert.strictEqual(parsedAfterUndo.items[0].id, 'clip-winner-A');
  assert.strictEqual(parsedAfterUndo.layers[0].id, 'visual-layer-0');
  assert.strictEqual(parsedAfterUndo.scenes, undefined, 'Cleared scenes on Undo must be removed from blocks_json');

  // Redo forward to S2 (-> rev 8)
  const resRedo = await saveTimelinePost(
    makeSaveReq({ projectId: PROJECT_ID, blocksJson: snapshotS2Blocks, expectedRevision: 7 })
  );
  assert.strictEqual(resRedo.status, 200);
  assert.strictEqual((await resRedo.json()).revision, 8);
  const parsedAfterRedo = parseTimelineFromBlocksJson(store.readRaw(PROJECT_ID)!);
  assert.strictEqual(parsedAfterRedo.items.length, 3);
  assert.strictEqual(parsedAfterRedo.scenes?.length, 1);
  console.log('[PASS Scenario 7] Undo/Redo persisted valid V2 snapshots (rev 4->5->6->7->8) with preserved IDs and scene clearing');

  // =========================================================================
  // SCENARIO 8: Stale client receiving 409 retrieves latest revision + state and reconciles safely
  // =========================================================================
  // Stale client still thinks revision is 2 (while server is at revision 8)
  const staleAttemptRes = await saveTimelinePost(
    makeSaveReq({
      projectId: PROJECT_ID,
      blocksJson: structureTimelineData([makeClip('stale-tab-clip', 0, 'x')], 1, 'youtube', DEFAULT_LAYERS),
      expectedRevision: 2,
    })
  );
  assert.strictEqual(staleAttemptRes.status, 409);
  const conflictPayload = await staleAttemptRes.json();
  assert.strictEqual(conflictPayload.currentRevision, 8);
  assert(conflictPayload.latestBlocksJson, '409 response must include latestBlocksJson for client reconciliation');

  // Client runs production reconciliation helper (`parseConflictReconciliationState`)
  const reconciled = parseConflictReconciliationState(conflictPayload);
  assert.strictEqual(reconciled.timelineRevision, 8);
  assert.strictEqual(reconciled.items.length, 3, 'Reconciled client receives all 3 latest server clips');
  assert(
    reconciled.aiMetadata?.projectAssetRegistry?.['sha256_new_upload_999'],
    'Reconciled client receives latest server aiMetadata and projectAssetRegistry'
  );

  // Reconciled client now appends a legitimate 4th clip using reconciled revision=8 -> succeeds as rev=9!
  const postReconcileItems = [
    ...reconciled.items,
    makeClip('clip-after-reconcile', 12, 'https://cdn.example/reconciled-4.mp4'),
  ];
  const postReconcileBlocks = structureTimelineData(
    postReconcileItems,
    reconciled.layerCount,
    reconciled.activePresetId || 'youtube',
    reconciled.layers,
    {
      scenes: reconciled.scenes,
      schemaRevision: reconciled.schemaRevision || '2.1',
    }
  );
  const postReconcileSave = await saveTimelinePost(
    makeSaveReq({
      projectId: PROJECT_ID,
      blocksJson: postReconcileBlocks,
      expectedRevision: reconciled.timelineRevision,
    })
  );
  assert.strictEqual(postReconcileSave.status, 200);
  const postReconcileBody = await postReconcileSave.json();
  assert.strictEqual(postReconcileBody.revision, 9);
  assert.strictEqual(store.readRaw(PROJECT_ID)!.layers[0].clips.length, 4);
  console.log('[PASS Scenario 8] Client receiving 409 reconciled to rev=8 with all server clips + metadata and cleanly saved rev=9');

  setProjectPersistenceSqlRunnerForTests(null);
  console.log('\nALL 8 P0-D CONCURRENCY REGRESSION SCENARIOS PASSED.');
}

runTests().catch((err) => {
  console.error('P0-D CONCURRENCY TEST FAILED:', err);
  process.exit(1);
});
