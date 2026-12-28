import assert from 'assert';
import { NextRequest } from 'next/server';
import { POST as saveTimelinePost } from '@/app/api/project/save-timeline/route';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import {
  compactCompiledCreativeProjectForPersistence,
  compactProjectAiMetadataForPersistence,
  hydrateProjectAiMetadataFromPersistence,
} from '@/lib/persistence/creative-metadata-compactor';
import {
  serializeTimelinePersistenceSnapshot,
  TimelineSaveController,
  type TimelineSaveOptions,
} from '@/lib/persistence/timeline-save-controller';
import {
  parseConflictReconciliationState,
  parseTimelineFromBlocksJson,
} from '@/components/studio/studio-page/utils/projectLoading';
import { structureTimelineData } from '@/lib/timeline-adapters';
import { computeAiMetadataDelta } from '@/lib/timeline-revision';
import { hasuraPostRaw, setHasuraTransportForTests } from '@/server/hasura-http';
import {
  extractTimelineRevision,
  materializeServerTimelineAtomic,
  mergeProjectPartialBlocksAtomic,
  readProjectBlocksWithRevision,
  saveTimelineWithCasAtomic,
  setProjectPersistenceSqlRunnerForTests,
  type SqlTupleResult,
} from '@/server/project/project-blocks-persistence';
import type {
  AssetSlot,
  ProjectAIMetadata,
  SharedStyleTokens,
  TimelineItem,
  TimelineLayer,
  VideoSceneDefinition,
} from '@/lib/types';

/**
 * In-memory PostgreSQL row-locked simulator matching `project-blocks-persistence.ts` single-CTE SQL.
 * Also records exact SQL byte lengths sent on each query so we can assert SQL bloat elimination.
 */
class InMemoryProjectCasDb {
  private rows = new Map<string, Record<string, any>>();
  public sqlHistory: Array<{ sqlBytes: number; readOnly: boolean }> = [];
  public failNextWithHttp500 = false;

  public seed(projectId: string, initialBlocks: Record<string, any>): void {
    this.rows.set(projectId.toLowerCase(), JSON.parse(JSON.stringify(initialBlocks)));
  }

  public readRaw(projectId: string): Record<string, any> {
    const row = this.rows.get(projectId.toLowerCase());
    if (!row) throw new Error(`Missing project ${projectId}`);
    return JSON.parse(JSON.stringify(row));
  }

  private extractProjectId(sql: string): string {
    const m = sql.match(/'([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'::uuid/i);
    if (!m) throw new Error(`Missing UUID in SQL: ${sql.slice(0, 120)}`);
    return m[1].toLowerCase();
  }

  private extractBase64JsonLiterals(sql: string): any[] {
    const out: any[] = [];
    const re = /convert_from\(decode\('([A-Za-z0-9+/=]+)', 'base64'\), 'UTF8'\)::jsonb/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sql)) !== null) {
      out.push(JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')));
    }
    return out;
  }

  public runner = async (sql: string, readOnly: boolean = false): Promise<SqlTupleResult> => {
    this.sqlHistory.push({ sqlBytes: Buffer.byteLength(sql, 'utf8'), readOnly });

    if (this.failNextWithHttp500 && !readOnly) {
      this.failNextWithHttp500 = false;
      throw new Error('Hasura SQL failed (500): simulated transient storage failure');
    }

    const projectId = this.extractProjectId(sql);
    const current = this.rows.get(projectId);

    if (readOnly || (!sql.includes('UPDATE "Voice_Studio"."projects"') && sql.includes('SELECT blocks_json::text'))) {
      if (!current) return { columns: ['blocks_json'], rows: [] };
      return {
        columns: ['blocks_json'],
        rows: [[JSON.stringify(current)]],
      };
    }

    // saveTimelineWithCasAtomic
    if (sql.includes('AS project_found') && sql.includes('AS did_update')) {
      const cols = ['project_found', 'did_update', 'effective_rev', 'effective_blocks'];
      if (!current) {
        return { columns: cols, rows: [['f', 'f', '0', '{}']] };
      }
      const expectedMatch = sql.match(/\(c\.current_rev\s*=\s*(\d+)\)\s*AS\s*rev_matches/);
      if (!expectedMatch) throw new Error('Missing c.current_rev CAS check in SQL');
      const expectedRev = Number(expectedMatch[1]);
      const curRev = extractTimelineRevision(current);
      const omitBlocksOnSave = sql.includes("WHEN EXISTS (SELECT 1 FROM upd) THEN '{}'::text");

      const literals = this.extractBase64JsonLiterals(sql);
      assert.strictEqual(
        literals.length,
        2,
        `saveTimelineWithCasAtomic must interpolate Base64 literals ONCE each (timeline_owned + patch_meta), got ${literals.length}`
      );
      const [timelineOwned, aiDelta] = literals;

      if (curRev !== expectedRev) {
        return {
          columns: cols,
          rows: [['t', 'f', String(curRev), JSON.stringify(current)]],
        };
      }

      const nextRev = curRev + 1;
      const curObj: Record<string, any> = Array.isArray(current) ? { blocks: current } : { ...current };
      const curMeta = curObj.aiMetadata && typeof curObj.aiMetadata === 'object' ? { ...curObj.aiMetadata } : {};
      const nextBlocks: Record<string, any> = {
        ...curObj,
        ...timelineOwned,
        timelineRevision: nextRev,
        aiMetadata: {
          ...curMeta,
          ...(aiDelta && typeof aiDelta === 'object' ? aiDelta : {}),
        },
      };
      this.rows.set(projectId, nextBlocks);
      return {
        columns: cols,
        rows: [['t', 't', String(nextRev), omitBlocksOnSave ? '{}' : JSON.stringify(nextBlocks)]],
      };
    }

    throw new Error(`Unsupported SQL in InMemoryProjectCasDb: ${sql.slice(0, 180)}`);
  };
}

function buildRealisticSixSceneCreativePlan(): CreativeProductionPlan {
  const fxDescriptions = [
    'isometric server rack lights illuminating GPU nodes sequentially',
    'high-velocity telemetry data streams racing across diagnostic lanes',
    'network expansion graph connecting regional H100 clusters',
    'energy storm transformation burst resolving cold-start bottleneck',
    'volumetric light rays illuminating Kubernetes command stage',
    'hero logo reveal stage with concentric telemetry horizon ring',
  ];

  const scenes = Array.from({ length: 6 }, (_, idx) => {
    const num = idx + 1;
    const startTimeSec = idx * 5;
    return {
      sceneId: `scene_0${num}`,
      sceneNumber: num,
      title: `Scene ${num}: Architectural Telemetry Module`,
      narrativeRole: num === 1 ? 'Inciting operational pain' : num === 6 ? 'Brand resolution & CTA' : 'Empirical telemetry proof',
      objective: `Demonstrate deterministic visual proof and low-latency GPU orchestration in stage ${num}.`,
      durationSec: 5,
      startTimeSec,
      endTimeSec: startTimeSec + 5,
      visualConcept: `High-contrast midnight telemetry stage with ${fxDescriptions[idx]}, parallax HUD cards, and bold kinetic typography.`,
      layoutDecisions: {
        compositionApproach: 'Dual-plane diagnostic framing with foreground terminal HUD and background procedural telemetry plane.',
        focalPoint: 'Primary terminal metric headline at optical center-left.',
        visualHierarchy: [
          `1st read: STAGE 0${num} headline and ${12 + num * 8}ms metric`,
          '2nd read: procedural telemetry motion plane and subtext callouts',
        ],
        spatialZones: [
          {
            zoneId: `z_${num}_hero`,
            role: 'terminal monitor surface',
            boundsPercent: { x: 10, y: 22, width: 76, height: 52 },
            contentDescription: `Monospace terminal HUD displaying stage ${num} orchestration telemetry.`,
            layerDepth: 'foreground',
          },
          {
            zoneId: `z_${num}_bg`,
            role: 'procedural telemetry field',
            boundsPercent: { x: 0, y: 0, width: 100, height: 100 },
            contentDescription: fxDescriptions[idx],
            layerDepth: 'background',
          },
        ],
        negativeSpaceUsage: 'Outer 10% Swiss grid breathing margin.',
      },
      requiredAssets: [
        {
          assetRequirementId: `req_sc${num}_01`,
          assetKind: 'motion_graphic_primitive',
          role: 'background',
          description: fxDescriptions[idx],
          visualStyleNotes: 'Electric cyan #06B6D4 and emerald #10B981 over #060A14 slate.',
          searchKeywords: ['gpu telemetry', 'isometric rack', 'data stream'],
          generationPrompt: `Procedural motion graphic: ${fxDescriptions[idx]}`,
          priority: 'essential',
        },
      ],
      layeringAndDepth: {
        depthStrategy: 'Three distinct Z-planes separating ambient telemetry grid, procedural motion, and foreground HUD.',
        layers: [
          {
            zIndex: 0,
            layerName: 'telemetry backdrop',
            layerRole: 'depth anchor',
            treatment: 'radial midnight gradient with 1px grid',
            blendOrOpacityNote: '100% base opacity',
          },
          {
            zIndex: 2,
            layerName: 'procedural telemetry primitive',
            layerRole: 'kinetic proof',
            treatment: fxDescriptions[idx],
            blendOrOpacityNote: 'screen blend at 90%',
          },
          {
            zIndex: 5,
            layerName: 'foreground terminal HUD',
            layerRole: 'primary typography & metric',
            treatment: 'sharp monospace headline + metric callout',
            blendOrOpacityNote: '100% foreground focal plane',
          },
        ],
      },
      cameraMovement: {
        movementType: num % 2 === 0 ? 'controlled macro push-in' : 'lateral parallax tracking pan',
        framing: 'architectural wide-to-medium diagnostic framing',
        motionPathDescription: 'Camera pushes 8% into focal metric with multi-plane depth separation.',
        speedCurve: 'smooth exponential easeInOutCubic',
        intensity: 'moderate',
      },
      textAndTypography: {
        headline: {
          text: `STAGE 0${num}: ${12 + num * 8}ms COLD START`,
          placementNotes: 'left-aligned at optical horizon, 64px bold monospace',
          hierarchyRank: 1,
          visualTreatment: 'typewriter character reveal with cyan accent cursor',
          emphasisWords: [`${12 + num * 8}ms`],
        },
        subtext: {
          text: 'Zero-wait Kubernetes H100 autoscaling across regional zones',
          placementNotes: '18px muted technical subline beneath headline',
          hierarchyRank: 2,
        },
        calloutElements: [
          {
            label: `NODE CLUSTER 0${num} // ONLINE`,
            purpose: 'live operational status badge',
            placementNotes: 'top-right diagnostic tag, 12px uppercase emerald',
          },
        ],
        typographyDirection: {
          fontPairingMood: 'terminal monospace + Swiss geometric sans',
          scaleContrast: '64px primary metric vs 14px telemetry callouts',
          alignmentStrategy: 'asymmetric left grid anchor',
          kineticTextBehavior: 'sequential character reveal followed by crisp lock',
        },
      },
      animationInstructions: {
        choreographyConcept: 'Procedural background awakens first, followed by terminal typewriter reveal and metric lock pulse.',
        timingBeats: [
          {
            offsetSec: 0.15,
            durationSec: 1.6,
            target: 'headline',
            action: 'types metric headline sequentially with blinking cursor',
            easingFeel: 'mechanical precision',
          },
          {
            offsetSec: 1.8,
            durationSec: 2.4,
            target: 'procedural telemetry primitive',
            action: 'expands data streams across active GPU nodes',
            easingFeel: 'energetic exponential',
          },
        ],
        continuousMotionNotes: 'Subtle continuous telemetry pulse across active nodes.',
      },
      transitionToNext: {
        type: idx === 5 ? 'fade to midnight horizon' : 'light pulse whip bridge',
        durationSec: 0.45,
        visualBridgeDescription: 'Cyan telemetry beam sweeps horizontally into the next module.',
        motivatedBy: 'Continuous packet flow between orchestration stages.',
      },
      audioInstructions: {
        narration: {
          hasVoiceover: true,
          spokenScript: `Stage ${num}: sub-second GPU scheduling eliminates cluster idle time across regional zones.`,
          vocalDeliveryTone: 'measured technical confidence',
          pacingWpmTarget: 135,
          pauseCues: ['0.3s pause after stage number'],
          syncWithVisualCue: 'Metric lands synchronously with camera pulse.',
        },
        musicCue: {
          roleInScene: 'minimalist modular synth pulse',
          energyLevel: 4,
          instrumentationFocus: 'sub-bass pulse and crisp digital percussion',
          dynamicChange: 'builds harmonic density into metric lock',
        },
        soundEffects: [
          {
            cueTimeOffsetSec: 0.2,
            sfxDescription: 'tactile mechanical keystrokes',
            sonicPurpose: 'reinforce typewriter reveal',
            intensity: 'subtle',
            searchKeywords: ['terminal typing', 'digital tick'],
          },
        ],
      },
    };
  });

  return {
    schemaVersion: '1.0.0',
    planId: 'cp_v1_p0_benchmark_6scenes',
    createdAt: '2026-12-08T00:00:00.000Z',
    title: 'Ghaymah Cloud — Deterministic GPU Orchestration',
    logline: 'Sub-second H100 autoscaling with live telemetry heatmaps and zero cold-start wait.',
    briefSummary: 'Six-scene technical launch film proving deterministic GPU orchestration.',
    language: 'en',
    textDirection: 'ltr',
    platform: 'youtube',
    aspectRatio: '16:9',
    resolution: { width: 1920, height: 1080, fps: 30 },
    totalDurationSec: 30,
    creativeDirection: {
      artisticDirection: 'Swiss architectural telemetry HUD over midnight slate.',
      visualStorytellingApproach: 'Progressive empirical proof from latency bottleneck to global horizon.',
      cinematicLanguage: 'Surgical 2.5D parallax planes with cyan/emerald diagnostic accents.',
      colorStrategy: {
        concept: 'Midnight slate with electric cyan primary and emerald efficiency accents.',
        palette: {
          primary: '#06B6D4',
          secondary: '#3B82F6',
          accent: '#10B981',
          background: '#060A14',
          surface: '#0F172A',
          textPrimary: '#F8FAFC',
          textMuted: '#94A3B8',
        },
        contrastMode: 'dark',
      },
      typographyStrategy: {
        headlineStyle: 'Geometric bold uppercase tracking',
        bodyStyle: 'Clean technical grotesk + monospace numerals',
        hierarchyRules: 'Single primary focal metric per beat',
        arabicTypographyNotes: 'Cairo Bold with generous line height when localized',
      },
      motionLanguage: {
        physicsProfile: 'Crisp exponential ease-out with zero bounce overshoot',
        pacingCurve: 'High-retention hook -> rhythmic proof cadence -> decisive CTA resolve',
        transitionPhilosophy: 'Motivated energy transfers',
      },
      soundArchitecture: {
        voiceoverStyle: 'Calm principal systems architect',
        musicDirection: 'Minimalist modular pulse',
        sfxPhilosophy: 'Tactile micro-telemetry ticks',
      },
    },
    sceneStructurePlan: {
      sceneCount: 6,
      sceneCountRationale: 'Six 5-second modules establish problem, orchestration engine, latency proof, CLI simplicity, cost clarity, and scale.',
      narrativeArc: 'Operational bottleneck -> architectural awakening -> empirical proof -> horizon scale.',
      pacingBreakdown: 'Balanced 5s diagnostic modules maintaining energetic technical rhythm.',
      progressionBeats: scenes.map((s) => ({
        sceneIndex: s.sceneNumber,
        beatName: s.title,
        emotionalShift: 'Tension -> Empirical clarity',
        cognitiveGoal: s.objective,
      })),
    },
    scenes: scenes as any,
    consistencyRules: {
      visualMotifs: ['1px cyan horizon rule', 'isometric rack telemetry pulse'],
      gridAndSafeAreaNotes: '80px outer title safe margin, 12-column Swiss grid',
      colorContinuityRules: ['Consistent #060A14 ground across all 6 scenes'],
      typographyContinuityRules: ['64px bold monospace metrics with emerald status tags'],
      motionContinuityRules: ['Exponential easeInOutCubic camera paths across cuts'],
    },
    qualitySelfCheck: {
      briefAlignmentNotes: 'Directly proves sub-second GPU autoscaling and cost transparency.',
      antiGenericVerification: 'Zero generic stock metaphors; every layer is domain-specific telemetry.',
      potentialWeaknessesAddressed: ['Balanced HUD text density to 2 elements per beat'],
    },
  } as unknown as CreativeProductionPlan;
}

function createRouteBackedFetch(onRequest?: (body: any, status: number, responseBytes: number) => void): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const fullUrl = urlStr.startsWith('http') ? urlStr : `http://localhost${urlStr}`;
    const bodyText = typeof init?.body === 'string' ? init.body : '';
    const parsedBody = bodyText ? JSON.parse(bodyText) : {};
    const req = new NextRequest(fullUrl, {
      method: init?.method || 'POST',
      headers: init?.headers as Record<string, string>,
      body: bodyText,
    });
    const res = await saveTimelinePost(req);
    const cloneText = await res.clone().text();
    onRequest?.(parsedBody, res.status, Buffer.byteLength(cloneText, 'utf8'));
    return res;
  }) as typeof fetch;
}

async function testDuplicateSaveEliminationQueueRecheckForceAndEdits(): Promise<void> {
  const db = new InMemoryProjectCasDb();
  setProjectPersistenceSqlRunnerForTests(db.runner);

  const projectId = 'bd32e73c-e292-457b-bc0c-e6c5daf336a6';
  db.seed(projectId, {
    schemaVersion: '2.0',
    timelineRevision: 0,
    aiMetadata: {
      projectAssetRegistry: {
        logo_1: { id: 'logo_1', url: 'https://cdn.example.com/logo.png', type: 'image', source: 'upload' },
      },
    },
  });

  const networkLog: Array<{ body: any; status: number; responseBytes: number }> = [];
  const fetchImpl = createRouteBackedFetch((body, status, responseBytes) => {
    networkLog.push({ body, status, responseBytes });
  });

  let itemsState: TimelineItem[] = [];
  const layersStateRef: { current: TimelineLayer[] } = { current: [] }; // Fresh project has EMPTY layers!
  const scenesRef: { current: VideoSceneDefinition[] } = { current: [] };
  const assetSlotsRef: { current: Record<string, AssetSlot> } = { current: {} };
  const styleTokensRef: { current: SharedStyleTokens | undefined } = { current: undefined };
  const initialMeta: ProjectAIMetadata = {
    projectAssetRegistry: {
      logo_1: { id: 'logo_1', url: 'https://cdn.example.com/logo.png', type: 'image', source: 'upload' } as any,
    },
  };
  const aiMetadataRef: { current: ProjectAIMetadata | undefined } = {
    current: JSON.parse(JSON.stringify(initialMeta)),
  };
  const baselineAiMetadataRef: { current: ProjectAIMetadata | undefined } = {
    current: JSON.parse(JSON.stringify(initialMeta)),
  };
  const schemaRevisionRef = { current: '2.0' };
  const timelineRevisionRef = { current: 0 };
  const lastSavedTimelineStateRef = {
    current: serializeTimelinePersistenceSnapshot({
      items: itemsState,
      layers: layersStateRef.current,
      scenes: scenesRef.current,
      assetSlots: assetSlotsRef.current,
      styleTokens: styleTokensRef.current,
      aiMetadata: aiMetadataRef.current,
    }),
  };

  let saveStatus: 'saved' | 'saving' | 'unsaved' | 'error' = 'saved';
  const saveErrors: Array<{ error: Error; opts?: TimelineSaveOptions }> = [];
  let feedbackAutosaveTriggeredInsideSetLayers = false;

  const controller = new TimelineSaveController({
    getProjectId: () => projectId,
    getActivePresetId: () => undefined,
    getManualLayerCount: () => 3,
    getAuthToken: () => 'test-jwt',
    layersStateRef,
    scenesRef,
    assetSlotsRef,
    styleTokensRef,
    aiMetadataRef,
    schemaRevisionRef,
    timelineRevisionRef,
    baselineAiMetadataRef,
    lastSavedTimelineStateRef,
    fetchImpl,
    onStatusChange: (next) => {
      saveStatus = next;
    },
    onSaveError: (error, opts) => {
      saveErrors.push({ error, opts });
    },
    onSyncLayersState: (nextLayers) => {
      // Simulate React re-rendering `usePersistence` autosave effect immediately when `setLayersState` runs!
      const reactEffectSnapshot = serializeTimelinePersistenceSnapshot({
        items: itemsState,
        layers: nextLayers,
        scenes: scenesRef.current,
        assetSlots: assetSlotsRef.current,
        styleTokens: styleTokensRef.current,
        aiMetadata: aiMetadataRef.current,
      });
      if (reactEffectSnapshot !== lastSavedTimelineStateRef.current) {
        feedbackAutosaveTriggeredInsideSetLayers = true;
        void controller.saveTimeline(itemsState, { silent: true });
      }
    },
    onConflictReconcile: async (conflictBody) => {
      const uncommittedDelta = computeAiMetadataDelta(
        baselineAiMetadataRef.current,
        aiMetadataRef.current
      );
      const reconciled = parseConflictReconciliationState(conflictBody);
      itemsState = reconciled.items;
      layersStateRef.current = reconciled.layers;
      scenesRef.current = reconciled.scenes || [];
      assetSlotsRef.current = reconciled.assetSlots || {};
      styleTokensRef.current = reconciled.styleTokens;
      baselineAiMetadataRef.current = reconciled.aiMetadata
        ? JSON.parse(JSON.stringify(reconciled.aiMetadata))
        : undefined;
      aiMetadataRef.current = uncommittedDelta
        ? ({ ...(reconciled.aiMetadata || {}), ...uncommittedDelta } as ProjectAIMetadata)
        : reconciled.aiMetadata;
      timelineRevisionRef.current = reconciled.timelineRevision;
      lastSavedTimelineStateRef.current = serializeTimelinePersistenceSnapshot({
        items: reconciled.items,
        layers: reconciled.layers,
        scenes: reconciled.scenes || [],
        assetSlots: reconciled.assetSlots || {},
        styleTokens: reconciled.styleTokens,
        aiMetadata: reconciled.aiMetadata,
      });
    },
  });

  // 1. Initial Creative Brain metadata save with empty layersState = [] AND a concurrently queued duplicate save
  const plan = buildRealisticSixSceneCreativePlan();
  const compiled = SceneCompiler.compileProductionPlan(plan);
  aiMetadataRef.current = {
    ...aiMetadataRef.current,
    creativeProductionPlan: plan,
    compiledCreativeProject: compiled,
  };

  // Fire Save #1 AND queue a redundant Save #2 while Save #1 is running
  await Promise.all([
    controller.saveTimeline(itemsState, { silent: true }),
    controller.saveTimeline(itemsState, { silent: true }),
  ]);

  assert.strictEqual(
    feedbackAutosaveTriggeredInsideSetLayers,
    false,
    'onSyncLayersState (setLayersState) must see synchronized lastSavedTimelineStateRef and NEVER schedule a feedback save'
  );
  assert.strictEqual(
    networkLog.length,
    1,
    `Initial AI metadata save + queued duplicate save must issue strictly 1 HTTP request (got ${networkLog.length})`
  );
  assert.strictEqual(timelineRevisionRef.current, 1);
  assert.ok(layersStateRef.current.length >= 1, 'Empty layersState must hydrate to canonical track(s) after save');
  assert.strictEqual(saveStatus, 'saved');
  assert.ok(
    networkLog[0].responseBytes < 220,
    `200 OK /api/project/save-timeline response must be minimal (<220 bytes, no blocks_json echo), got ${networkLog[0].responseBytes} bytes`
  );

  // 2. Subsequent redundant autosave exits immediately with 0 network traffic
  await controller.saveTimeline(itemsState, { silent: true });
  assert.strictEqual(networkLog.length, 1, 'Redundant post-save autosave must exit with 0 network traffic');

  // 3. Forced save ({ force: true }) still executes deliberately
  await controller.saveTimeline(itemsState, { force: true });
  assert.strictEqual(networkLog.length, 2, 'Deliberate { force: true } save must execute even when snapshot is clean');
  assert.strictEqual(timelineRevisionRef.current, 2);

  // 4. Genuine Native Timeline edit persists cleanly
  itemsState = [
    {
      id: 'clip_hero_1',
      layerId: layersStateRef.current[0].id,
      type: 'motion_graphics',
      name: 'Scene 1 Motion Clip',
      start: 0,
      startTime: 0,
      duration: 5,
      content: 'STAGE 01',
    } as unknown as TimelineItem,
  ];
  await controller.saveTimeline(itemsState, { silent: true });
  assert.strictEqual(networkLog.length, 3, 'Genuine timeline clip edit must persist');
  assert.strictEqual(timelineRevisionRef.current, 3);

  // 5. CAS 409 conflict remains safe (returns latestBlocksJson even when omitBlocksOnSave=true on 200s)
  await saveTimelineWithCasAtomic({
    projectId,
    expectedRevision: 3,
    timelineBlocks: structureTimelineData(
      [
        {
          id: 'remote_clip_99',
          layerId: 'layer-1',
          type: 'visual',
          name: 'Remote Tab Clip',
          start: 5,
          startTime: 5,
          duration: 4,
          content: 'Remote Clip',
        } as unknown as TimelineItem,
      ],
      3,
      '16:9',
      layersStateRef.current
    ) as unknown as Record<string, any>,
    aiMetadataDelta: { directorNote: 'concurrent-tab-note' } as any,
    sqlRunner: db.runner,
    omitBlocksOnSave: true,
  });
  // Stale client still at revision 3 edits aiMetadata and tries to save
  aiMetadataRef.current = {
    ...aiMetadataRef.current,
    customClientDraftTag: 'preserve-me-across-409',
  } as any;
  await controller.saveTimeline(itemsState, { silent: true });
  assert.strictEqual(networkLog[networkLog.length - 1].status, 409, 'Stale revision must return HTTP 409');
  assert.strictEqual(timelineRevisionRef.current, 4, 'Client must reconcile to remote revision 4');
  assert.strictEqual((aiMetadataRef.current as any).customClientDraftTag, 'preserve-me-across-409');
  assert.strictEqual(itemsState.some((it) => it.id === 'remote_clip_99'), true);

  // Follow-up save after reconciliation succeeds at revision 5
  await controller.saveTimeline(itemsState, { silent: true });
  assert.strictEqual(timelineRevisionRef.current, 5);

  // 6. Failed saves are never discarded silently
  db.failNextWithHttp500 = true;
  itemsState = [
    ...itemsState,
    {
      id: 'clip_after_error',
      layerId: 'layer-1',
      type: 'visual',
      name: 'Must Not Be Lost',
      start: 9,
      startTime: 9,
      duration: 3,
      content: 'Must Not Be Lost',
    } as unknown as TimelineItem,
  ];
  await controller.saveTimeline(itemsState, { silent: true });
  assert.strictEqual(saveStatus, 'error', 'Silent autosave failure must flip saveStatus to error');
  assert.strictEqual(saveErrors.length, 1, 'Silent autosave failure must invoke onSaveError');
  assert.strictEqual(timelineRevisionRef.current, 5, 'Failed save must not advance client revision');

  // Next autosave retries the still-dirty snapshot and succeeds!
  await controller.saveTimeline(itemsState, { silent: true });
  assert.strictEqual(saveStatus, 'saved');
  assert.strictEqual(timelineRevisionRef.current, 6);

  console.log(
    '  [Save Controller & CAS] PASS — 1 save on fresh AI metadata, 0 network on queued duplicate, {force:true}, genuine edits, 409 CAS, and non-silent error recovery verified'
  );
}

async function testMetadataCompactionPayloadSizeAndCustomEditPreservation(): Promise<void> {
  const db = new InMemoryProjectCasDb();
  setProjectPersistenceSqlRunnerForTests(db.runner);

  const projectId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  db.seed(projectId, { schemaVersion: '2.0', timelineRevision: 0 });

  const plan = buildRealisticSixSceneCreativePlan();
  const compiled = SceneCompiler.compileProductionPlan(plan);

  const fullHydratedMeta: ProjectAIMetadata = {
    creativeProductionPlan: plan,
    compiledCreativeProject: compiled,
    projectAssetRegistry: {
      asset_hero: {
        id: 'asset_hero',
        url: 'https://cdn.example.com/hero.png',
        type: 'image',
        source: 'upload',
      } as any,
    },
    assetAnalyses: {
      asset_hero: { summary: 'High contrast telemetry frame' } as any,
    },
    creationChat: {
      threadId: 'thread_01',
      messages: [{ id: 'm1', role: 'user', content: 'Build launch video' }],
    } as any,
  };

  const uncompactedMetaBytes = Buffer.byteLength(JSON.stringify(fullHydratedMeta), 'utf8');
  const uncompactedCompiledBytes = Buffer.byteLength(JSON.stringify(compiled), 'utf8');

  const compactedMeta = compactProjectAiMetadataForPersistence(fullHydratedMeta)!;
  const compactedMetaBytes = Buffer.byteLength(JSON.stringify(compactedMeta), 'utf8');
  const compactedCompiledBytes = Buffer.byteLength(
    JSON.stringify(compactedMeta.compiledCreativeProject),
    'utf8'
  );

  // Verify redundant fields were stripped when deterministically reconstructible
  assert.strictEqual((compactedMeta.compiledCreativeProject as any).masterDocument, undefined);
  assert.strictEqual((compactedMeta.compiledCreativeProject as any).creativePlanContract, undefined);
  for (const sc of compactedMeta.compiledCreativeProject!.scenes) {
    assert.strictEqual(sc.document.baseline, undefined, 'Unedited scene baseline must be stripped on persist');
  }
  assert.ok(
    compactedCompiledBytes < uncompactedCompiledBytes * 0.45,
    `compiledCreativeProject must shrink by >55% (before=${uncompactedCompiledBytes}, after=${compactedCompiledBytes})`
  );

  // Persist through saveTimelineWithCasAtomic and measure actual SQL size too
  await saveTimelineWithCasAtomic({
    projectId,
    expectedRevision: 0,
    timelineBlocks: structureTimelineData([], 3, '16:9', []) as unknown as Record<string, any>,
    aiMetadataDelta: fullHydratedMeta,
    sqlRunner: db.runner,
    omitBlocksOnSave: true,
  });
  const actualSqlBytes = db.sqlHistory[db.sqlHistory.length - 1].sqlBytes;
  // Previously: 14x uncompacted Base64 (~14 * (uncompactedMetaBytes * 4/3))!
  const legacy14xSqlEstimate = Math.round(14 * Math.ceil(uncompactedMetaBytes / 3) * 4);
  assert.ok(
    actualSqlBytes < legacy14xSqlEstimate * 0.1,
    `Single-CTE compacted SQL (${actualSqlBytes} B) must be >90% smaller than legacy 14x SQL (${legacy14xSqlEstimate} B)`
  );

  // Reload from persisted blocks_json via parseTimelineFromBlocksJson and verify lossless reconstruction
  const persistedBlocks = db.readRaw(projectId);
  const reloaded = parseTimelineFromBlocksJson(persistedBlocks);
  assert.ok(reloaded.aiMetadata?.compiledCreativeProject?.masterDocument, 'masterDocument must be hydrated on reload');
  assert.strictEqual(
    reloaded.aiMetadata!.compiledCreativeProject!.masterDocument.elements.length,
    compiled.masterDocument.elements.length,
    'Hydrated masterDocument must contain all stitched scene elements'
  );
  assert.ok(
    reloaded.aiMetadata!.compiledCreativeProject!.creativePlanContract,
    'creativePlanContract must be hydrated on reload'
  );
  const reloadedScenesList = reloaded.aiMetadata!.compiledCreativeProject!.scenes;
  for (let i = 0; i < compiled.scenes.length; i++) {
    const scReloaded = reloadedScenesList[i];
    assert.ok(scReloaded.document.baseline, `Scene ${i + 1} .baseline must be restored on reload`);
    assert.strictEqual(
      scReloaded.document.elements.length,
      compiled.scenes[i].document.elements.length
    );
  }
  // Sibling metadata intact
  assert.strictEqual(Boolean(reloaded.aiMetadata?.projectAssetRegistry?.asset_hero), true);
  assert.strictEqual((reloaded.aiMetadata?.assetAnalyses as any)?.asset_hero?.summary, 'High contrast telemetry frame');
  assert.strictEqual((reloaded.aiMetadata?.creationChat as any)?.threadId, 'thread_01');

  // Now test CUSTOM USER EDITS: modify scene 1 text & position (diverging from scene 1 baseline)
  // AND add a custom master-only overlay element directly to masterDocument!
  const editedCompiled = JSON.parse(JSON.stringify(reloaded.aiMetadata!.compiledCreativeProject!));
  const originalScene0Headline = editedCompiled.scenes[0].document.elements[0].content;
  editedCompiled.scenes[0].document.elements[0].content = 'USER CUSTOMIZED HEADLINE — MUST PERSIST';
  editedCompiled.scenes[0].document.elements[0].x += 77;
  editedCompiled.masterDocument.elements.push({
    id: 'custom_master_watermark',
    name: 'Custom Master Overlay',
    type: 'text',
    content: 'MASTER CUSTOM WATERMARK',
    x: 1500,
    y: 960,
    width: 340,
    height: 60,
    rotation: 0,
    scale: 1,
    opacity: 0.9,
    zIndex: 99,
    startTime: 0,
    endTime: 30,
  });

  const compactedEdited = compactCompiledCreativeProjectForPersistence(editedCompiled, plan)!;
  assert.ok(
    compactedEdited.scenes[0].document.baseline,
    'Edited scene[0] MUST preserve its distinct .baseline so Reset to Baseline still works'
  );
  assert.strictEqual(
    compactedEdited.scenes[1].document.baseline,
    undefined,
    'Unedited scene[1] must still strip its identical .baseline'
  );
  assert.ok(
    compactedEdited.masterDocument,
    'Custom-edited masterDocument MUST be preserved when it diverges from stitched scenes'
  );
  assert.ok(
    (compactedEdited.masterDocument as any).baseline,
    'Divergent masterDocument.baseline MUST be preserved when masterDocument was edited so Reset to Baseline works'
  );

  const hydratedEdited = hydrateProjectAiMetadataFromPersistence({
    ...compactedMeta,
    compiledCreativeProject: compactedEdited,
  })!;
  assert.strictEqual(
    hydratedEdited.compiledCreativeProject!.scenes[0].document.elements[0].content,
    'USER CUSTOMIZED HEADLINE — MUST PERSIST'
  );
  assert.strictEqual(
    hydratedEdited.compiledCreativeProject!.scenes[0].document.baseline!.elements[0].content,
    originalScene0Headline,
    'Original baseline headline on edited scene[0] must remain intact after round-trip'
  );
  assert.strictEqual(
    hydratedEdited.compiledCreativeProject!.masterDocument.elements.some(
      (el) => el.id === 'custom_master_watermark'
    ),
    true,
    'Custom masterDocument element must survive save + reload intact'
  );

  console.log(
    `  [Metadata Compaction] PASS — aiMetadata ${uncompactedMetaBytes} B -> ${compactedMetaBytes} B ` +
      `(compiledProject ${uncompactedCompiledBytes} B -> ${compactedCompiledBytes} B, SQL ${legacy14xSqlEstimate} B -> ${actualSqlBytes} B), custom edits & baselines preserved`
  );
}

async function testBoundedExponentialBackoffAndNonIdempotentSafety(): Promise<void> {
  // Restore real defaultHasuraSqlRunner (null SQL override) backed by deterministic Hasura transport seam
  setProjectPersistenceSqlRunnerForTests(null);

  let mode: 'transient_502_twice_then_200' | 'always_502' = 'transient_502_twice_then_200';
  let requestAttempts = 0;

  setHasuraTransportForTests(async (_url, payloadStr) => {
    requestAttempts++;
    const parsedBody = payloadStr ? JSON.parse(payloadStr) : {};

    if (mode === 'always_502' || requestAttempts <= 2) {
      const code = requestAttempts === 2 ? 503 : 502;
      return {
        status: code,
        ok: false,
        text: `${code} Bad Gateway (upstream proxy reset)`,
        contentType: 'text/plain',
      };
    }

    const sql: string = parsedBody?.args?.sql || '';
    if (sql.includes('AS project_found') && sql.includes('AS did_update')) {
      return {
        status: 200,
        ok: true,
        contentType: 'application/json',
        text: JSON.stringify({
          result_type: 'TuplesOk',
          result: [
            ['project_found', 'did_update', 'effective_rev', 'effective_blocks'],
            ['t', 't', '2', '{}'],
          ],
        }),
      };
    }

    return {
      status: 200,
      ok: true,
      contentType: 'application/json',
      text: JSON.stringify({
        result_type: 'TuplesOk',
        result: [
          ['blocks_json'],
          [JSON.stringify({ schemaVersion: '2.0', timelineRevision: 1 })],
        ],
      }),
    };
  });

  const mockGraphqlUrl = 'http://127.0.0.1:8080/v1/graphql';
  const mockQueryUrl = 'http://127.0.0.1:8080/v2/query';

  const prevEndpoint = process.env.HASURA_GRAPHQL_URL;
  const prevPublicEndpoint = process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL;
  const prevSecret = process.env.HASURA_ADMIN_SECRET;
  process.env.HASURA_GRAPHQL_URL = mockGraphqlUrl;
  process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL = mockGraphqlUrl;
  process.env.HASURA_ADMIN_SECRET = 'test-secret';

  try {
    // 1. Pure read-only SQL recovers from 502 + 503 on attempt 3
    requestAttempts = 0;
    mode = 'transient_502_twice_then_200';
    const readRes = await readProjectBlocksWithRevision('bd32e73c-e292-457b-bc0c-e6c5daf336a6');
    assert.strictEqual(requestAttempts, 3, 'Read-only SQL must retry 502 + 503 and succeed on attempt 3');
    assert.strictEqual(readRes?.revision, 1);

    // 2. CAS-protected timeline save recovers from 502 + 503 on attempt 3
    requestAttempts = 0;
    mode = 'transient_502_twice_then_200';
    const casRes = await saveTimelineWithCasAtomic({
      projectId: 'bd32e73c-e292-457b-bc0c-e6c5daf336a6',
      expectedRevision: 1,
      timelineBlocks: structureTimelineData([], 3, '16:9', []) as unknown as Record<string, any>,
      aiMetadataDelta: { note: 'cas-idempotent-write' } as any,
      omitBlocksOnSave: true,
      sqlOptions: { baseBackoffMs: 10, maxBackoffMs: 40 },
    });
    assert.strictEqual(requestAttempts, 3, 'CAS timeline save must retry transient 502/503 and recover');
    assert.strictEqual(casRes.status, 'saved');
    assert.strictEqual(casRes.revision, 2);

    // 3. Non-idempotent append write (`appendActivity`) MUST NOT retry 502 (strictly 1 attempt!)
    requestAttempts = 0;
    mode = 'always_502';
    await assert.rejects(
      () =>
        mergeProjectPartialBlocksAtomic({
          projectId: 'bd32e73c-e292-457b-bc0c-e6c5daf336a6',
          patch: {
            appendActivity: { id: 'act_1', message: 'non-idempotent array append' },
          },
          sqlOptions: { baseBackoffMs: 10, maxBackoffMs: 40 },
        }),
      /Hasura SQL error \(502\)/
    );
    assert.strictEqual(
      requestAttempts,
      1,
      `Non-idempotent appendActivity patch MUST NOT retry 502 (expected 1 attempt, got ${requestAttempts})`
    );

    // 4. Unconditional timeline overwrite (`materializeServerTimelineAtomic`) MUST NOT retry 502
    requestAttempts = 0;
    mode = 'always_502';
    await assert.rejects(
      () =>
        materializeServerTimelineAtomic({
          projectId: 'bd32e73c-e292-457b-bc0c-e6c5daf336a6',
          timelineBlocks: structureTimelineData([], 3, '16:9', []) as unknown as Record<string, any>,
        }),
      /Hasura SQL error \(502\)/
    );
    assert.strictEqual(
      requestAttempts,
      1,
      `Unconditional materializeServerTimelineAtomic MUST NOT retry 502 (expected 1 attempt, got ${requestAttempts})`
    );

    // 5. Raw GraphQL mutation without explicit retryTransient5xx opt-in MUST NOT retry 502
    requestAttempts = 0;
    mode = 'always_502';
    const mutRes = await hasuraPostRaw(
      mockQueryUrl,
      JSON.stringify({ query: 'mutation InsertUsage { insert_usage_one(object: { tokens: 100 }) { id } }' }),
      { 'x-hasura-admin-secret': 'test-secret' },
      { baseBackoffMs: 10, maxBackoffMs: 40 }
    );
    assert.strictEqual(mutRes.status, 502);
    assert.strictEqual(
      requestAttempts,
      1,
      'Unattested GraphQL mutation must never auto-retry 502'
    );
  } finally {
    setHasuraTransportForTests(null);
    process.env.HASURA_GRAPHQL_URL = prevEndpoint;
    process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL = prevPublicEndpoint;
    process.env.HASURA_ADMIN_SECRET = prevSecret;
  }

  console.log(
    '  [Transient 5xx Retry & Idempotency Guard] PASS — CAS/reads recover from 502/503; non-idempotent writes never retry'
  );
}

async function runAll(): Promise<void> {
  console.log('=== Running P0-B Persistence Stabilization & Compaction Regression Suite ===');
  await testDuplicateSaveEliminationQueueRecheckForceAndEdits();
  await testMetadataCompactionPayloadSizeAndCustomEditPreservation();
  await testBoundedExponentialBackoffAndNonIdempotentSafety();
  console.log('=== ALL P0-B PERSISTENCE STABILIZATION TESTS PASSED ===');
}

runAll().catch((err) => {
  console.error('P0-B Persistence Test Suite FAILED:', err);
  process.exit(1);
});
