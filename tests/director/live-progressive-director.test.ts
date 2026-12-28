import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_RETAINED_SESSION_EVENTS,
  appendSessionEventBuffered,
  replayEventsSince,
  type CreationSessionEvent,
} from '@/lib/creation-chat/session-events';
import {
  setCreationJobsSqlRunnerForTests,
  appendCreationJobSessionEventAtomic,
  requestCreationJobPause,
  finalizePausedCreationJob,
  resumePausedCreationJob,
  prepareScopedRetryCreationJob,
} from '@/server/creation-chat/creation-jobs-db';
import { extractBrandStopwords, decomposeAssetSearchSpec } from '@/lib/creative-brain/asset-search-spec';
import { SFXMintProvider } from '@/server/providers/sfx/SFXMintProvider';
import { evaluateSceneAssetReadiness } from '@/server/ai/creative-brain/CreativeAssetIntelligenceService';
import {
  stampUserModifiedFields,
  mergeAiPatchRespectingUserEdits,
  resolvePendingAiSuggestion,
  markAiElementDeleted,
} from '@/lib/creative-brain/user-edit-protection';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import {
  hasPlacedTimelineContent,
  evaluateCreativeBrainTimelineReadiness,
  upsertCreativeBrainSceneToTimeline,
} from '@/lib/creative-brain/timeline-materializer';
import { evaluateExportReadinessGate } from '@/components/studio/studio-page/hooks/useExportActions';
import { calculateCreationJobRequiredCredits } from '@/server/credits/background-job-billing';
import type { CreativeProductionPlan, CreativeScenePlan } from '@/lib/creative-brain/types';

const FIXTURE_PATH = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');

function loadFixturePlan(): CreativeProductionPlan {
  const base = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8')) as CreativeProductionPlan;
  const plan = structuredClone(base);
  plan.planId = 'plan_prog_test_1';
  plan.scenes = plan.scenes.slice(0, 3).map((sc, idx) => ({
    ...structuredClone(sc),
    sceneNumber: idx + 1,
    sceneId: `scene_0${idx + 1}`,
    durationSec: 4,
    startTimeSec: idx * 4,
    endTimeSec: (idx + 1) * 4,
  }));
  plan.totalDurationSec = 12;
  return plan;
}

async function runTests() {
  console.log('=== Running Live Progressive AI Director Offline Acceptance Suite (Zero Paid APIs) ===');

  // 1. Atomic Session Events Ring Buffer + Truncated History Detection
  let bufState = {
    events: [] as CreationSessionEvent[],
    oldestRetainedSeq: 0,
    latestSeq: 0,
  };
  for (let i = 0; i < MAX_RETAINED_SESSION_EVENTS + 15; i++) {
    const res = appendSessionEventBuffered(
      bufState,
      {
        generationSessionId: 'sess_1',
        jobId: 'job_1',
        projectId: 'proj_1',
        type: 'scene_updated',
        sceneId: 'scene_01',
        payload: { tick: i },
      }
    );
    bufState = res.nextState;
  }
  const { events: buf, oldestRetainedSeq: oldest, latestSeq: latest } = bufState;
  assert.strictEqual(buf.length, MAX_RETAINED_SESSION_EVENTS);
  assert.strictEqual(latest, MAX_RETAINED_SESSION_EVENTS + 15);
  assert.strictEqual(oldest, 16);

  const staleReplay = replayEventsSince(buf, 5, oldest, latest);
  assert.strictEqual(staleReplay.historyTruncated, true, 'Must flag historyTruncated when sinceSeq < oldest-1');
  assert.strictEqual(staleReplay.authoritativeSnapshotRequired, true);

  const freshReplay = replayEventsSince(buf, latest - 3, oldest, latest);
  assert.strictEqual(freshReplay.historyTruncated, false);
  assert.strictEqual(freshReplay.events.length, 3);
  console.log('  [PASS 1] Ordered Session Event buffer, retention cap, and truncated-history detection verified');

  // 2. Concurrent appendCreationJobSessionEventAtomic + Cooperative Pause/Resume/Scoped Retry (Mock SQL)
  const dbRow: any = {
    id: '00000000-0000-4000-8000-000000000101',
    project_id: '00000000-0000-4000-8000-000000000201',
    user_id: '00000000-0000-4000-8000-000000000301',
    job_type: 'video_production',
    status: 'running',
    execution_mode: 'server_worker',
    idempotency_key: 'idem_prog_1',
    current_step_key: 'designing_storyboard',
    progress_percent: 30,
    steps_json: [{ key: 'designing_storyboard', labelAr: 'x', labelEn: 'x', status: 'running' }],
    input_payload: {
      pipelineMode: 'progressive_live',
      generationSessionId: 'sess_atomic_1',
      billing: { reservationId: 'res_1', reservedCredits: 12, billingStatus: 'reserved' },
    },
    checkpoint_json: {
      generationSessionId: 'sess_atomic_1',
      sessionState: 'active',
      latestEventSeq: 0,
      oldestRetainedSeq: 0,
      sessionEvents: [],
      peerKey: 'preserved_peer_data',
    },
    result_summary: null,
    error_code: null,
    error_message: null,
    worker_id: 'worker_1',
    worker_lease: new Date(Date.now() + 60_000).toISOString(),
    retry_count: 0,
    created_at: new Date().toISOString(),
    started_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    completed_at: null,
  };
  const JOB_COLS = [
    'id', 'project_id', 'user_id', 'job_type', 'status', 'execution_mode', 'idempotency_key',
    'current_step_key', 'progress_percent', 'steps_json', 'input_payload', 'checkpoint_json',
    'result_summary', 'error_code', 'error_message', 'worker_id', 'worker_lease', 'retry_count',
    'created_at', 'started_at', 'updated_at', 'completed_at',
  ];
  const rowArr = () => JOB_COLS.map((c) => dbRow[c]);

  setCreationJobsSqlRunnerForTests(async (sql) => {
    if (sql.includes('SELECT checkpoint_json')) {
      return { columns: ['checkpoint_json', 'project_id', 'status'], rows: [[dbRow.checkpoint_json, dbRow.project_id, dbRow.status]] };
    }
    if (sql.includes('SELECT ') && sql.includes('FROM "Voice_Studio"."creation_production_jobs"')) {
      return { columns: JOB_COLS, rows: [rowArr()] };
    }
    if (sql.includes('UPDATE "Voice_Studio"."creation_production_jobs"')) {
      const b64Match = sql.match(/checkpoint_json = convert_from\(decode\('([A-Za-z0-9+/=]+)', 'base64'\), 'UTF8'\)::jsonb/);
      if (b64Match) {
        dbRow.checkpoint_json = JSON.parse(Buffer.from(b64Match[1], 'base64').toString('utf8'));
      }
      const statusB64 = sql.match(/status = convert_from\(decode\('([A-Za-z0-9+/=]+)', 'base64'\), 'UTF8'\)/);
      if (statusB64) {
        dbRow.status = Buffer.from(statusB64[1], 'base64').toString('utf8');
      } else if (sql.includes("status = 'queued'")) {
        dbRow.status = 'queued';
      }
      if (sql.includes('worker_id = NULL')) dbRow.worker_id = null;
      if (sql.includes('worker_lease = NULL')) dbRow.worker_lease = null;
      return { columns: JOB_COLS, rows: [rowArr()] };
    }
    return { columns: [], rows: [] };
  });

  try {
    const emittedConcurrently = await Promise.all([
      appendCreationJobSessionEventAtomic(dbRow.id, {
        generationSessionId: 'sess_atomic_1',
        jobId: dbRow.id,
        projectId: dbRow.project_id,
        type: 'scene_plan_ready',
        sceneId: 'scene_01',
        payload: { idx: 1 },
      }),
      appendCreationJobSessionEventAtomic(dbRow.id, {
        generationSessionId: 'sess_atomic_1',
        jobId: dbRow.id,
        projectId: dbRow.project_id,
        type: 'scene_plan_ready',
        sceneId: 'scene_02',
        payload: { idx: 2 },
      }),
      appendCreationJobSessionEventAtomic(dbRow.id, {
        generationSessionId: 'sess_atomic_1',
        jobId: dbRow.id,
        projectId: dbRow.project_id,
        type: 'asset_resolved',
        sceneId: 'scene_01',
        requirementId: 'req_1',
        payload: { idx: 3 },
      }),
    ]);
    const seqs = emittedConcurrently.map((r) => r!.event.seq);
    assert.deepStrictEqual(seqs, [1, 2, 3], `Expected serialized monotonic seq [1,2,3], got ${JSON.stringify(seqs)}`);
    assert.strictEqual(dbRow.checkpoint_json.peerKey, 'preserved_peer_data', 'Must not clobber peer checkpoint keys');

    await requestCreationJobPause(dbRow.id);
    assert.strictEqual(dbRow.checkpoint_json.sessionState, 'pause_requested');
    await finalizePausedCreationJob(dbRow.id, 'worker_1');
    assert.strictEqual(dbRow.status, 'queued');
    assert.strictEqual(dbRow.worker_id, null);
    assert.strictEqual(dbRow.checkpoint_json.sessionState, 'paused');

    const resumed = await resumePausedCreationJob(dbRow.id, { skipKick: true });
    assert.ok(resumed);
    assert.strictEqual(dbRow.checkpoint_json.sessionState, 'active');

    await finalizePausedCreationJob(dbRow.id, undefined);
    const scoped = await prepareScopedRetryCreationJob({
      jobId: dbRow.id,
      scope: 'asset',
      sceneId: 'scene_02',
      requirementId: 'req_hero',
    });
    assert.ok(scoped);
    assert.strictEqual(dbRow.checkpoint_json.retryScope?.scope, 'asset');
    assert.strictEqual(dbRow.checkpoint_json.retryScope?.sceneId, 'scene_02');
    assert.strictEqual(dbRow.checkpoint_json.retryScope?.requirementId, 'req_hero');
  } finally {
    setCreationJobsSqlRunnerForTests(null);
  }
  console.log('  [PASS 2] Atomic concurrent event sequencing, pause/finalize/resume, and scoped retry verified');

  // 3. Brand-word Stock Leak Strip & SFXMint 429 Cooldown Continuity
  const plan = loadFixturePlan();
  plan.brandIdentity = {
    brandName: 'Muejam Studio',
    primaryColor: '#00B4D8',
    accentColor: '#10B981',
  };
  plan.title = 'Muejam Studio Spark Launch';
  const stopwords = extractBrandStopwords(plan);
  assert.ok(stopwords.includes('muejam') && stopwords.includes('studio'), 'Expected brand tokens in stopword list');
  const spec = decomposeAssetSearchSpec(
    {
      assetRequirementId: 'req_brand_test',
      assetKind: 'video_footage',
      role: 'hero_subject',
      description: 'muejam studio white geometric sleek workspace',
      visualStyleNotes: 'minimal white',
      searchKeywords: ['muejam', 'studio', 'workspace'],
      priority: 'essential',
    },
    plan.scenes[0],
    plan
  );
  assert.ok(
    !spec.coreSubjectAction.toLowerCase().includes('muejam') && !spec.coreSubjectAction.toLowerCase().includes('studio'),
    `Brand tokens leaked into query: "${spec.coreSubjectAction}"`
  );

  SFXMintProvider.resetGlobalStateForTests();
  assert.strictEqual(SFXMintProvider.getCooldownRemainingMs(), 0);
  console.log('  [PASS 3] Brand-word stock filtering & SFXMint state hygiene verified');

  // 4. Honest Readiness: VO essential ONLY when required, optional SFX miss degrades cleanly, essential visual missing blocks critical
  const planNoVo = {
    ...plan,
    audioDirection: {
      ...plan.audioDirection,
      voiceoverStrategy: { ...plan.audioDirection?.voiceoverStrategy, required: false },
    },
  } as CreativeProductionPlan;
  const sceneNoVo: CreativeScenePlan = {
    ...plan.scenes[0],
    audioInstructions: {
      ...plan.scenes[0].audioInstructions,
      narration: { ...plan.scenes[0].audioInstructions?.narration, hasVoiceover: false, spokenScript: '' },
      soundEffects: [{
        cueTimeOffsetSec: 0,
        sfxDescription: 'whoosh',
        sonicPurpose: 'whoosh',
        intensity: 'subtle',
        searchKeywords: ['whoosh'],
      }],
    },
  };
  const s1Ready = evaluateSceneAssetReadiness({
    scene: sceneNoVo,
    plan: planNoVo,
    ctx: {
      resolvedAssets: {
        [plan.scenes[0].requiredAssets[0]?.assetRequirementId || 'req_1']: {
          url: 'https://cdn.local/hero.png',
          mediaType: 'image',
        },
      },
      resolvedSceneBackdrops: { [plan.scenes[0].sceneId]: { url: 'https://cdn.local/bg.png', mediaType: 'image' } },
      resolvedVoiceovers: {},
      resolvedSfx: {},
      sceneVisualAudits: {},
    },
    visualDecisions: (sceneNoVo.requiredAssets || []).map((r) => ({
      sceneNumber: sceneNoVo.sceneNumber,
      sceneId: sceneNoVo.sceneId,
      requirementId: r.assetRequirementId,
      layerRole: 'replace_zone' as const,
      decision: 'existing_user_asset' as const,
      assetUrl: 'https://cdn.local/hero.png',
      queriesSearched: [],
      candidatesEvaluated: 0,
      reason: 'ok',
    })),
    sfxResolutions: [{
      sceneNumber: sceneNoVo.sceneNumber,
      sceneId: sceneNoVo.sceneId,
      cueIndex: 0,
      cueTimeOffsetSec: 0,
      description: 'whoosh',
      queriesSearched: ['whoosh'],
      status: 'failed',
      provider: 'synthesized_sfx',
      error: '429_degraded',
    }],
    voiceoverResolutions: [],
  });
  assert.notStrictEqual(s1Ready.status, 'blocked_critical', 'Optional SFX & non-required VO must never block scene readiness');

  const sceneMissingEssential = {
    ...plan.scenes[0],
    visualExecutionMode: 'stock_footage_broll' as const,
    requiredAssets: [{
      assetRequirementId: 'req_essential_hero',
      assetKind: 'video_footage' as const,
      role: 'hero_subject' as const,
      description: 'Developer typing code on laptop',
      visualStyleNotes: 'dark desk',
      searchKeywords: ['developer laptop'],
      priority: 'essential' as const,
    }],
  };
  const s1Blocked = evaluateSceneAssetReadiness({
    scene: sceneMissingEssential,
    plan,
    ctx: {
      resolvedAssets: {},
      resolvedSceneBackdrops: {},
      resolvedVoiceovers: {},
      resolvedSfx: {},
      sceneVisualAudits: {},
    },
    visualDecisions: [{
      sceneNumber: sceneMissingEssential.sceneNumber,
      sceneId: sceneMissingEssential.sceneId,
      requirementId: 'req_essential_hero',
      layerRole: 'replace_zone',
      decision: 'skipped',
      queriesSearched: [],
      candidatesEvaluated: 0,
      reason: 'stock_rejected',
    }],
    sfxResolutions: [],
    voiceoverResolutions: [],
  });
  assert.strictEqual(s1Blocked.status, 'blocked_critical', 'Essential missing visual must fail honestly as blocked_critical');
  assert.ok(s1Blocked.unresolvedRequiredIds.includes('req_essential_hero'));
  console.log('  [PASS 4] Honest scene readiness (optional VO/SFX vs essential visual blocker) verified');

  // 5. False "0s" Collision Fix, Isolated AI Draft Upsert, User-Edit Protection & Accept/Keep
  assert.strictEqual(
    hasPlacedTimelineContent([], [{ id: 'c1', text: 'unplaced', duration: 0 } as any]).hasContent,
    false,
    'Empty timeline with 0s unplaced card must not report existing content'
  );

  const provisionalScene = SceneCompiler.compileProvisionalScene(plan, plan.scenes[0], {
    sceneIndex: 0,
    expectedSceneCount: 3,
    generationSessionId: 'sess_upsert_1',
    aiSourceRevision: 1,
  });

  const existingUserItem: any = {
    id: 'user_clip_1',
    type: 'video',
    name: 'User Intro',
    start: 0,
    duration: 2,
    layerIndex: 0,
    layerId: 'layer_0',
    visible: true,
    metadata: { ownership: 'user' },
  };

  let up1 = upsertCreativeBrainSceneToTimeline({
    generationSessionId: 'sess_upsert_1',
    plan,
    scene: plan.scenes[0],
    compiledScene: provisionalScene,
    sceneStatus: 'provisional',
    aiSourceRevision: 1,
    insertionMode: 'isolated_tracks',
    existingItems: [existingUserItem],
    existingLayers: [{ id: 'layer_0', order: 0, name: 'Main Layer', type: 'visual', isVisible: true, isMuted: false, isLocked: false, clips: [] }],
  });
  assert.strictEqual(up1.status, 'upserted');
  assert.ok(up1.timelineItems.some((i) => i.id === 'user_clip_1'), 'Existing user clip must be preserved untouched');
  const draftMotion = up1.timelineItems.find((i) => i.metadata?.generationSessionId === 'sess_upsert_1' && i.motionGraphics)!;
  assert.ok(draftMotion, 'AI Draft motion scene must be upserted onto isolated layer');

  // User edits headline + deletes an overlay element + locks another element
  const firstTextEl = draftMotion.motionGraphics!.elements.find((e) => e.type === 'text')!;
  const lockedEl = draftMotion.motionGraphics!.elements.find((e) => e.id !== firstTextEl.id);
  const editedDoc = {
    ...draftMotion.motionGraphics!,
    elements: draftMotion.motionGraphics!.elements.map((el) => {
      if (el.id === firstTextEl.id) {
        return stampUserModifiedFields({ ...el, text: 'User Custom Headline' }, ['text']);
      }
      if (lockedEl && el.id === lockedEl.id) {
        return { ...el, isLocked: true };
      }
      return el;
    }),
  };
  const withDeleted = lockedEl ? markAiElementDeleted(editedDoc, []) : editedDoc;
  const userEditedItems = up1.timelineItems.map((it) =>
    it.id === draftMotion.id ? { ...it, motionGraphics: withDeleted } : it
  );

  // Incoming background AI update with new text & resolved visual must NOT overwrite user's text!
  const updatedProvisionalBase = SceneCompiler.patchSceneResolvedAsset(provisionalScene, {
    kind: 'backdrop',
    url: 'https://cdn.local/verified-backdrop.jpg',
    mediaType: 'image',
    aiSourceRevision: 2,
    generationSessionId: 'sess_upsert_1',
  });
  const updatedProvisional = {
    ...updatedProvisionalBase,
    document: {
      ...updatedProvisionalBase.document,
      elements: updatedProvisionalBase.document.elements.map((el) =>
        el.id === firstTextEl.id ? { ...el, text: 'AI Revised Headline v2', fontSize: 64 } : el
      ),
    },
  };

  const up2 = upsertCreativeBrainSceneToTimeline({
    generationSessionId: 'sess_upsert_1',
    plan,
    scene: plan.scenes[0],
    compiledScene: updatedProvisional,
    sceneStatus: 'ready',
    aiSourceRevision: 2,
    insertionMode: 'isolated_tracks',
    existingItems: userEditedItems,
    existingLayers: up1.layers,
  });
  assert.strictEqual(up2.status, 'upserted');
  const uniqueIdsAfterUp2 = new Set(up2.timelineItems.map((i) => i.id));
  assert.strictEqual(uniqueIdsAfterUp2.size, up2.timelineItems.length, 'Every upserted timeline item ID must be unique');

  // Re-running upsert for the same session+scene revision must remain strictly idempotent (zero growth)
  const up3 = upsertCreativeBrainSceneToTimeline({
    generationSessionId: 'sess_upsert_1',
    plan,
    scene: plan.scenes[0],
    compiledScene: updatedProvisional,
    sceneStatus: 'ready',
    aiSourceRevision: 3,
    insertionMode: 'isolated_tracks',
    existingItems: up2.timelineItems,
    existingLayers: up2.layers,
  });
  assert.strictEqual(up3.timelineItems.length, up2.timelineItems.length, 'Repeated upsert must not duplicate items');

  const mergedMotion = up2.timelineItems.find((i) => i.id === draftMotion.id)!;
  const mergedHeadline = mergedMotion.motionGraphics!.elements.find((e) => e.id === firstTextEl.id)!;
  assert.strictEqual(mergedHeadline.text, 'User Custom Headline', 'User headline edit must be preserved during background update');
  assert.strictEqual(
    mergedHeadline.pendingAiSuggestions?.text?.value,
    'AI Revised Headline v2',
    'Conflicting AI text update must queue in pendingAiSuggestions'
  );

  // Verify Accept AI / Keep Mine works cleanly
  const kept = resolvePendingAiSuggestion(mergedHeadline, 'text', 'keep');
  assert.strictEqual(kept.text, 'User Custom Headline');
  assert.strictEqual(kept.pendingAiSuggestions?.text, undefined);

  const accepted = resolvePendingAiSuggestion(mergedHeadline, 'text', 'accept');
  assert.strictEqual(accepted.text, 'AI Revised Headline v2');
  assert.strictEqual(accepted.pendingAiSuggestions?.text, undefined);
  console.log('  [PASS 5] 0s fix, isolated AI Draft upsert, idempotency, user-edit protection & Accept/Keep verified');

  // 6. Export Gate & Billing Guard Checks
  const blockedGate = evaluateExportReadinessGate({
    status: 'blocked_critical',
    canExport: false,
    criticalBlockers: [{ sceneId: 'scene_01', sceneNumber: 1, code: 'UNRESOLVED_ESSENTIAL_VISUAL', message: 'Missing hero' }],
    warnings: [],
    sceneStatuses: { scene_01: 'blocked_critical' },
  } as any);
  assert.strictEqual(blockedGate.action, 'block');
  assert.strictEqual(blockedGate.blockers.length, 1);

  const degradedGate = evaluateExportReadinessGate({
    status: 'ready_with_warnings',
    canExport: true,
    criticalBlockers: [],
    warnings: [{ sceneId: 'scene_01', sceneNumber: 1, code: 'UNRESOLVED_SFX', message: 'Optional SFX fallback used' }],
    sceneStatuses: { scene_01: 'ready_with_optional_degradation' },
  } as any);
  assert.strictEqual(degradedGate.action, 'warn_and_proceed');
  assert.strictEqual(degradedGate.warningCount, 1);

  const firstReserve = calculateCreationJobRequiredCredits({
    jobType: 'video_production',
    engine: 'creative_brain',
    generateVoiceover: true,
    briefInput: { brief: 'Test progressive SaaS spot', durationSec: 30, language: 'en' } as any,
  } as any);
  const scopedRetryReserve = calculateCreationJobRequiredCredits({
    jobType: 'video_production',
    engine: 'creative_brain',
    generateVoiceover: true,
    repairSceneIds: ['scene_02'],
    resumeCheckpoint: {
      completedPlan: plan,
      progressiveAnalysisBilled: true,
      billedVoiceoverSceneIds: ['scene_01', 'scene_02', 'scene_03'],
    },
  });
  assert.ok(
    scopedRetryReserve.estimatedVoiceoverCredits === 0 && scopedRetryReserve.totalRequiredCredits <= firstReserve.totalRequiredCredits,
    'Scoped retry must not double-charge completed analysis or billed VO scenes'
  );
  console.log('  [PASS 6] Official Export gate & progressive/retry billing non-duplication verified');
  console.log('=== ALL 6 LIVE PROGRESSIVE DIRECTOR OFFLINE ACCEPTANCE GROUPS PASSED (PAID_API_CALLS=0) ===');
}

void runTests().catch((err) => {
  console.error('Live progressive director test failed:', err);
  process.exit(1);
});
