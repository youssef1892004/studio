import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import {
  evaluateCreativeBrainTimelineReadiness,
  materializeCreativeBrainToTimeline,
} from '@/lib/creative-brain/timeline-materializer';
import {
  normalizeCreativeBrainPlan,
  normalizeSceneDirectorPlan,
} from '@/lib/creative-plan-contract';
import { structureTimelineData, flattenTimelineData } from '@/lib/timeline-adapters';
import {
  parseTimelineFromBlocksJson,
  parseConflictReconciliationState,
} from '@/components/studio/studio-page/utils/projectLoading';
import {
  saveTimelineWithCasAtomic,
  setProjectPersistenceSqlRunnerForTests,
  type SqlRunnerFn,
} from '@/server/project/project-blocks-persistence';
import { POST as saveTimelinePost } from '@/app/api/project/save-timeline/route';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { GeneratedDirectorPlan } from '@/server/ai/director/SceneDirectorService';
import type {
  ProjectAIMetadata,
  StudioBlock,
  TimelineItem,
  TimelineLayer,
  VideoSceneDefinition,
  AssetSlot,
} from '@/lib/types';

function makeThreeScenePlan(): CreativeProductionPlan {
  return {
    schemaVersion: '1.0.0',
    planId: 'cb_plan_3scenes_test',
    createdAt: '2026-12-07T00:00:00.000Z',
    title: 'Muejam Studio 3-Scene Launch',
    logline: 'Show real footage, live telemetry, and brand reveal.',
    aspectRatio: '16:9',
    requestedDurationSec: 15,
    totalDurationSec: 15,
    textDirection: 'ltr',
    modelAttribution: {
      provider: 'deepinfra',
      model: 'deepseek-v4-pro',
      returnedModel: 'deepseek-v4-pro',
      latencyMs: 120,
      totalTokens: 900,
    },
    creativeDirection: {
      overallCreativeConcept: 'Kinetic editorial product launch',
      creativeThesisRationale: 'Lead with real footage then prove with metrics.',
      artisticDirection: 'High-contrast dark studio',
      visualStorytellingApproach: 'Footage-grounded narrative',
      cinematicLanguage: 'Measured push-ins',
      colorStrategy: {
        palette: {
          primary: '#00B4D8',
          secondary: '#023E8A',
          accent: '#10B981',
          background: '#060A13',
          surface: '#0F172A',
          textPrimary: '#F8FAFC',
          textMuted: '#94A3B8',
        },
        contrastRationale: 'Crisp legibility over dark surfaces',
      },
      editingRhythm: {
        pacingProfile: 'balanced',
        averageCutCadenceSec: 5,
        energyCurve: ['hook', 'proof', 'cta'],
        rhythmNotes: '5s per beat',
      },
    },
    storyboard: {
      sceneCount: 3,
      sceneCountRationale: 'Three clear beats fit 15 seconds.',
      narrativeArc: 'Hook -> Proof -> Brand Reveal',
      pacingBreakdown: '5s + 5s + 5s',
      progressionBeats: [
        { sceneIndex: 1, beatName: 'Hook', emotionalShift: 'Curiosity', cognitiveGoal: 'See the workflow' },
        { sceneIndex: 2, beatName: 'Proof', emotionalShift: 'Confidence', cognitiveGoal: 'Verify speed' },
        { sceneIndex: 3, beatName: 'CTA', emotionalShift: 'Action', cognitiveGoal: 'Try Muejam' },
      ],
    },
    scenes: [
      {
        sceneId: 'cb_scene_1',
        sceneNumber: 1,
        title: 'Opening Footage',
        narrativeRole: 'hook',
        objective: 'Show the creator editing live',
        visualConcept: 'Creator timeline footage with kinetic title',
        durationSec: 5,
        startTimeSec: 0,
        endTimeSec: 5,
        creativeRationale: 'Real footage anchors trust immediately.',
        layoutDecisions: {
          compositionApproach: 'asymmetric_left_copy',
          focalPoint: 'center_right',
          visualHierarchy: ['headline', 'background'],
          spatialZones: [
            {
              zoneId: 'bg_footage_1',
              role: 'background',
              layerDepth: 'background',
              boundsPercent: { x: 0, y: 0, width: 100, height: 100 },
              contentDescription: 'Studio editing footage',
            },
          ],
        },
        cameraMovement: {
          movementType: 'slow_push_in',
          framing: 'medium',
          motionPathDescription: 'Gentle 4% zoom in',
        },
        layeringAndDepth: {
          depthStrategy: 'Footage below kinetic headline',
          layers: [{ layerName: 'bg', role: 'background', opacity: 1 }],
        },
        textAndTypography: {
          headline: { text: 'Edit Faster Today', visualTreatment: 'bold', placementNotes: 'left' },
          subtext: { text: 'Direct timeline precision', placementNotes: 'left' },
          typographyDirection: { fontPairingMood: 'modern' },
          calloutLabels: [],
        },
        animationInstructions: {
          choreographyConcept: 'Smooth editorial reveal',
          timingBeats: [{ target: 'headline', offsetSec: 0.2, preset: 'slide_in_up', durationSec: 0.4 }],
        },
        audioInstructions: {
          narration: {
            hasVoiceover: true,
            spokenScript: 'Edit faster with direct timeline control.',
            vocalDeliveryTone: 'confident',
            syncWithVisualCue: 'headline',
          },
          musicCue: { mood: 'uplifting', energyLevel: 6 },
          soundEffects: [
            {
              cueTimeOffsetSec: 0.1,
              sfxDescription: 'Subtle whoosh intro',
              sonicPurpose: 'Scene entrance',
              intensity: 'medium',
            },
          ],
          audioTransitionNote: 'clean cut',
        },
        requiredAssets: [
          {
            assetRequirementId: 'req_footage_1',
            assetKind: 'video_footage',
            role: 'background',
            description: 'Creator studio clip',
            visualStyleNotes: 'Clean 1080p',
            searchKeywords: ['studio', 'editing'],
            priority: 'essential',
            matchedUserAssetId: 'user_clip_1',
          },
          {
            assetRequirementId: 'req_vo_1',
            assetKind: 'voiceover',
            role: 'voiceover',
            description: 'Scene 1 narration',
            visualStyleNotes: '',
            searchKeywords: [],
            priority: 'essential',
          },
        ],
        transitionToNext: {
          type: 'cross_dissolve',
          durationSec: 0.4,
          visualBridgeDescription: 'Smooth dissolve',
          motivatedBy: 'Continuity',
        },
      },
      {
        sceneId: 'cb_scene_2',
        sceneNumber: 2,
        title: 'Performance Proof',
        narrativeRole: 'proof',
        objective: 'Highlight 10x render speed',
        visualConcept: 'Still image backdrop with 10x metric card',
        durationSec: 5,
        startTimeSec: 5,
        endTimeSec: 10,
        creativeRationale: 'Concrete numbers validate the hook.',
        layoutDecisions: {
          compositionApproach: 'split_screen',
          focalPoint: 'right_metric',
          visualHierarchy: ['counter', 'headline', 'background'],
          spatialZones: [
            {
              zoneId: 'hero_img_2',
              role: 'hero_subject',
              layerDepth: 'background',
              boundsPercent: { x: 0, y: 0, width: 100, height: 100 },
              contentDescription: 'Render workstation',
            },
          ],
        },
        cameraMovement: {
          movementType: 'static',
          framing: 'wide',
          motionPathDescription: 'Steady metric hold',
        },
        layeringAndDepth: {
          depthStrategy: 'Still plate with telemetry card',
          layers: [{ layerName: 'hero', role: 'foreground', opacity: 0.96 }],
        },
        textAndTypography: {
          headline: { text: 'Zero Compromises', visualTreatment: 'bold', placementNotes: 'left' },
          typographyDirection: { fontPairingMood: 'technical' },
          calloutLabels: [{ label: '10x Faster', purpose: 'Render speed', placementNotes: 'right_col' }],
        },
        animationInstructions: {
          choreographyConcept: 'Metric pop-in focus',
          timingBeats: [{ target: 'counter', offsetSec: 0.3, preset: 'pop_in', durationSec: 0.4 }],
        },
        audioInstructions: {
          narration: {
            hasVoiceover: true,
            spokenScript: 'Render ten times faster without losing quality.',
            vocalDeliveryTone: 'clear',
            syncWithVisualCue: 'counter',
          },
          musicCue: { mood: 'energetic', energyLevel: 7 },
          soundEffects: [],
          audioTransitionNote: 'smooth',
        },
        requiredAssets: [
          {
            assetRequirementId: 'req_still_2',
            assetKind: 'still_image',
            role: 'hero_subject',
            description: 'Workstation still',
            visualStyleNotes: 'Crisp studio lighting',
            searchKeywords: ['workstation'],
            priority: 'essential',
          },
          {
            assetRequirementId: 'req_vo_2',
            assetKind: 'voiceover',
            role: 'voiceover',
            description: 'Scene 2 narration',
            visualStyleNotes: '',
            searchKeywords: [],
            priority: 'essential',
          },
        ],
        transitionToNext: {
          type: 'curtain_reveal',
          durationSec: 0.4,
          visualBridgeDescription: 'Curtain reveal to brand',
          motivatedBy: 'Outro reveal',
        },
      },
      {
        sceneId: 'cb_scene_3',
        sceneNumber: 3,
        title: 'Brand Reveal',
        narrativeRole: 'cta',
        objective: 'Close with Muejam Studio CTA',
        visualConcept: 'Procedural motion graphics closing card',
        durationSec: 5,
        startTimeSec: 10,
        endTimeSec: 15,
        creativeRationale: 'Clean procedural motion outro.',
        layoutDecisions: {
          compositionApproach: 'centered',
          focalPoint: 'center',
          visualHierarchy: ['headline', 'cta'],
          spatialZones: [
            {
              zoneId: 'ambient_3',
              role: 'background',
              layerDepth: 'background',
              boundsPercent: { x: 0, y: 0, width: 100, height: 100 },
              contentDescription: 'Ambient gradient',
            },
          ],
        },
        cameraMovement: {
          movementType: 'slow_pull_back',
          framing: 'centered',
          motionPathDescription: 'Subtle reveal pull-back',
        },
        layeringAndDepth: {
          depthStrategy: 'Procedural motion layers',
          layers: [{ layerName: 'bg', role: 'background', opacity: 1 }],
        },
        textAndTypography: {
          headline: { text: 'Start Creating Now', visualTreatment: 'hero', placementNotes: 'center' },
          typographyDirection: { fontPairingMood: 'modern' },
          calloutLabels: [{ label: 'muejam.com', purpose: 'Call to action', placementNotes: 'center' }],
        },
        animationInstructions: {
          choreographyConcept: 'Centered brand outro fade',
          timingBeats: [{ target: 'headline', offsetSec: 0.15, preset: 'fade_in', durationSec: 0.4 }],
        },
        audioInstructions: {
          narration: {
            hasVoiceover: true,
            spokenScript: 'Start creating with Muejam Studio today.',
            vocalDeliveryTone: 'warm',
            syncWithVisualCue: 'headline',
          },
          musicCue: { mood: 'resolving', energyLevel: 5 },
          soundEffects: [
            {
              cueTimeOffsetSec: 0.2,
              sfxDescription: 'Brand chime',
              sonicPurpose: 'CTA accent',
              intensity: 'subtle',
            },
          ],
          audioTransitionNote: 'fade out',
        },
        requiredAssets: [
          {
            assetRequirementId: 'req_vo_3',
            assetKind: 'voiceover',
            role: 'voiceover',
            description: 'Scene 3 narration',
            visualStyleNotes: '',
            searchKeywords: [],
            priority: 'essential',
          },
        ],
        transitionToNext: {
          type: 'cut',
          durationSec: 0,
          visualBridgeDescription: 'End',
          motivatedBy: 'End of video',
        },
      },
    ],
    audioDirection: {
      overallAudioPhilosophy: 'Clear voiceover over ducked electronic bed',
      voiceoverStrategy: { narratorPersona: 'Confident studio host' },
      musicDirection: {
        genreAndStyle: 'Modern Electronic',
        tempoBpmRange: '110-120 BPM',
        duckingStrategy: 'Duck music under speech',
        musicPromptForSourcing: 'Modern upbeat electronic',
      },
      soundDesignDirection: { sonicSignature: 'Crisp whooshes and chimes' },
    },
  } as unknown as CreativeProductionPlan;
}

function compileMockedThreeScenePlan(plan: CreativeProductionPlan) {
  return SceneCompiler.compileProductionPlan(plan, {
    strictDurationBudget: false,
    resolvedAssets: {
      user_clip_1: {
        assetId: 'user_clip_1',
        assetRequirementId: 'req_footage_1',
        url: 'https://cdn.example.com/footage/creator_cut.mp4',
        mediaType: 'video',
        name: 'creator_cut.mp4',
        trimBeforeSec: 4.5,
        durationSec: 22.0,
        provider: 'user_upload',
      },
      req_still_2: {
        assetRequirementId: 'req_still_2',
        url: 'https://cdn.example.com/images/workstation.jpg',
        mediaType: 'image',
        name: 'workstation.jpg',
        provider: 'pixabay',
        providerAssetId: 'pix_9911',
        sourcePageUrl: 'https://pixabay.com/photos/9911',
      },
    },
    resolvedVoiceovers: {
      cb_scene_1: { url: 'https://cdn.example.com/vo/s1.mp3', durationSec: 4.1, voiceId: 'voice_ar_1' },
      cb_scene_2: { url: 'https://cdn.example.com/vo/s2.mp3', durationSec: 4.2, voiceId: 'voice_ar_1' },
      cb_scene_3: { url: 'https://cdn.example.com/vo/s3.mp3', durationSec: 3.9, voiceId: 'voice_ar_1' },
    },
    resolvedSfx: {
      cb_scene_1_sfx_0: {
        url: 'https://cdn.example.com/sfx/whoosh.mp3',
        durationSec: 1.1,
        provider: 'sfxmint',
        providerAssetId: 'sfx_101',
        license: 'CC0-1.0',
        title: 'Whoosh Intro',
      },
      cb_scene_3_sfx_0: {
        url: 'https://cdn.example.com/sfx/chime.mp3',
        durationSec: 1.0,
        provider: 'sfxmint',
        providerAssetId: 'sfx_102',
        license: 'CC0-1.0',
        title: 'Brand Chime',
      },
    },
    resolvedMusic: {
      url: 'https://cdn.example.com/music/bed.mp3',
      title: 'Modern Studio Bed',
      durationSec: 30,
      volume: 0.65,
    },
  });
}

function createInMemoryCasSqlRunner(initialBlocksJson: Record<string, any>): {
  sqlRunner: SqlRunnerFn;
  getState: () => { revision: number; blocksJson: Record<string, any> };
} {
  let storedBlocks: Record<string, any> = structuredClone(initialBlocksJson);

  const sqlRunner: SqlRunnerFn = async (sql: string, readOnly?: boolean) => {
    const decodeMatch = sql.match(/decode\('([A-Za-z0-9+/=]+)',\s*'base64'\)/g) || [];
    if (readOnly) {
      return {
        columns: ['blocks_json'],
        rows: [[JSON.stringify(storedBlocks)]],
      };
    }

    const revMatch = sql.match(/c\.current_rev = (\d+)/);
    const expectedRev = revMatch ? Number(revMatch[1]) : -1;
    const currentRev = typeof storedBlocks.timelineRevision === 'number' ? storedBlocks.timelineRevision : 0;

    if (expectedRev !== currentRev) {
      return {
        columns: ['project_found', 'did_update', 'effective_rev', 'effective_blocks'],
        rows: [['t', 'f', String(currentRev), JSON.stringify(storedBlocks)]],
      };
    }

    const decodedPayloads = decodeMatch.map((expr) => {
      const b64 = expr.match(/decode\('([^']+)'/)?.[1] || '';
      return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
    });

    const timelineOwned = decodedPayloads[0] || {};
    const aiDelta = decodedPayloads[1] || {};
    const mergedMeta = {
      ...(storedBlocks.aiMetadata || {}),
      ...(aiDelta || {}),
    };

    const nextRev = currentRev + 1;
    storedBlocks = {
      ...storedBlocks,
      ...timelineOwned,
      aiMetadata: mergedMeta,
      timelineRevision: nextRev,
    };

    return {
      columns: ['project_found', 'did_update', 'effective_rev', 'effective_blocks'],
      rows: [['t', 't', String(nextRev), JSON.stringify(storedBlocks)]],
    };
  };

  return {
    sqlRunner,
    getState: () => ({
      revision: typeof storedBlocks.timelineRevision === 'number' ? storedBlocks.timelineRevision : 0,
      blocksJson: structuredClone(storedBlocks),
    }),
  };
}

async function runTests() {
  console.log('================================================================');
  console.log('Muejam Studio — Creative Brain → Native Timeline Integration Suite');
  console.log('================================================================\n');

  const plan = makeThreeScenePlan();
  const compiled = compileMockedThreeScenePlan(plan);

  // 1. Empty timeline application
  const emptyResult = materializeCreativeBrainToTimeline({
    plan,
    compiledProject: compiled,
    projectId: '11111111-1111-4111-8111-111111111111',
    existingItems: [],
    existingLayers: [
      { id: 'empty-v1-layer-id', name: 'Video 1', type: 'visual', order: 0, isLocked: false, isVisible: true, clips: [] },
    ],
    existingCards: [],
    activePresetId: 'tiktok',
  });
  assert.equal(emptyResult.status, 'applied', `Empty timeline application should succeed: ${emptyResult.error} | planValid=${emptyResult.readiness.planValid} | compiledValid=${emptyResult.readiness.compiledValid} | compErrors=${JSON.stringify(compiled.validation.errors)}`);
  assert.equal(emptyResult.appliedRange.startSec, 0, 'Empty timeline starts at 0s');
  assert.equal(emptyResult.appliedRange.endSec, 15, 'Empty timeline ends at 15s');
  assert.equal(emptyResult.activePresetId, 'youtube', 'Empty timeline adopts plan 16:9 preset');
  assert.ok(
    emptyResult.timelineItems.some((i) => i.sceneId === 'cb_scene_1' && i.layerId === 'empty-v1-layer-id'),
    'Existing empty Video 1 layer ID is preserved'
  );
  console.log('  [PASS] 1. Empty timeline application starts at 0s and preserves layer ID');

  // 2. Distinct planning paths (Creative Brain vs Scene Director)
  const directorResult = normalizeSceneDirectorPlan({
    planId: 'sd_plan_1',
    title: 'Director Plan',
    targetDuration: 5,
    totalDuration: 5,
    scenes: [
      {
        sceneId: 'sd_scene_1',
        order: 0,
        name: 'Hook',
        duration: 5,
        narrativeStage: 'hook',
        scriptSegment: 'Hello',
        visualPrompt: 'Studio',
        visualAssetType: 'video',
        searchKeywords: [],
        audioIntent: {
          narration: { text: 'Hello', targetDuration: 3, status: 'pending', voiceId: 'v1' },
          soundEffects: [],
          music: { mood: 'calm', genre: 'ambient', tempo: 'slow', prompt: 'Bed', coverage: 'full_project', volume: 0.1, ducking: true, status: 'provider_unavailable' },
        },
      },
    ],
  } as unknown as GeneratedDirectorPlan);
  assert.equal(emptyResult.creativePlanContract?.contract.source, 'creative_brain');
  assert.equal(directorResult.contract.source, 'scene_director');
  assert.notEqual(
    emptyResult.creativePlanContract?.contract.source,
    directorResult.contract.source,
    'Creative Brain and Scene Director keep distinct planning paths'
  );
  console.log('  [PASS] 2. Creative Brain and Scene Director retain distinct contract paths');

  // 3. Invalid or unresolved assets & unsupported scene content
  const brokenPlan = makeThreeScenePlan();
  brokenPlan.scenes[1].requiredAssets.push({
    assetRequirementId: 'req_missing_essential',
    assetKind: 'still_image',
    role: 'hero_subject',
    description: 'Missing essential hero image',
    visualStyleNotes: '',
    searchKeywords: [],
    priority: 'essential',
    matchedUserAssetId: 'non_existent_user_asset',
  });
  const brokenCompiled = compileMockedThreeScenePlan(brokenPlan);
  const blockedReadiness = evaluateCreativeBrainTimelineReadiness({
    plan: brokenPlan,
    compiledProject: brokenCompiled,
    availableAssets: [],
  });
  assert.equal(blockedReadiness.uiState, 'partially_applicable');
  assert.equal(blockedReadiness.canApply, false, 'Full apply disabled when scene has invalid/missing essential asset');
  assert.equal(blockedReadiness.canApplyPartial, true, 'Partial apply allowed for remaining ready scenes');
  assert.ok(blockedReadiness.invalidAssetReferences.length > 0, 'Missing user asset flagged cleanly');

  const blockedAttempt = materializeCreativeBrainToTimeline({
    plan: brokenPlan,
    compiledProject: brokenCompiled,
    allowPartial: false,
  });
  assert.equal(blockedAttempt.status, 'blocked', 'Default apply blocks rather than creating broken timeline items');
  assert.equal(blockedAttempt.timelineItems.length, 0);

  const partialAttempt = materializeCreativeBrainToTimeline({
    plan: brokenPlan,
    compiledProject: brokenCompiled,
    allowPartial: true,
  });
  assert.equal(partialAttempt.status, 'partially_applied');
  assert.deepEqual(partialAttempt.appliedSceneIds, ['cb_scene_1', 'cb_scene_3']);
  assert.equal(partialAttempt.skippedScenes.length, 1);
  assert.equal(partialAttempt.skippedScenes[0].sceneId, 'cb_scene_2');
  assert.ok(partialAttempt.warnings.some((w) => w.includes('curtain_reveal')), 'Unsupported/approximated transition produces explicit warning');
  console.log('  [PASS] 3. Invalid/unresolved assets blocked safely & partial application reports skipped scenes + warnings');

  // 4. Full 3-Scene E2E Lifecycle on Non-Empty Timeline (Apply -> Unrelated Preserved -> Duplicate Prevented -> Undo -> Redo -> Save/Reload -> CAS 409 -> Ownership)
  const unrelatedItem: TimelineItem = {
    id: 'unrelated_clip_1',
    name: 'Existing Intro Clip',
    type: 'video',
    start: 0,
    duration: 6,
    content: 'https://cdn.example.com/existing/intro.mp4',
    url: 'https://cdn.example.com/existing/intro.mp4',
    layerId: 'existing-visual-layer',
    layerIndex: 0,
    mediaStartOffset: 1.0,
    trimStart: 1.0,
    trimEnd: 7.0,
  };
  const lockedLayer: TimelineLayer = {
    id: 'locked-visual-layer',
    name: 'Locked Watermark',
    type: 'visual',
    order: 1,
    isLocked: true,
    isVisible: true,
    clips: [],
  };
  const existingLayers: TimelineLayer[] = [
    { id: 'existing-visual-layer', name: 'Video 1', type: 'visual', order: 0, isLocked: false, isVisible: true, clips: [unrelatedItem] },
    lockedLayer,
  ];
  const existingCard: StudioBlock = {
    id: 'existing_card_1',
    project_id: '11111111-1111-4111-8111-111111111111',
    block_index: '0',
    content: { time: 1, blocks: [], version: '2.28.2' },
    created_at: '2026-12-07T00:00:00.000Z',
  };
  const existingScene: VideoSceneDefinition = {
    sceneId: 'existing_scene_0',
    id: 'existing_scene_0',
    name: 'Existing Intro',
    order: 0,
    start: 0,
    duration: 6,
    narrativeStage: 'hook',
    linkedClipIds: ['unrelated_clip_1'],
  };
  const existingSlot: AssetSlot = {
    slotId: 'existing_slot_0',
    label: 'Existing Slot',
    allowedTypes: ['video'],
    fit: 'cover',
    isReplaced: false,
    targetClipId: 'unrelated_clip_1',
  };
  const initialAiMeta: ProjectAIMetadata = {
    creativeProductionPlan: plan,
    compiledCreativeProject: compiled,
    creationChat: {
      version: '1.0',
      stage: 'ready',
      attachments: [],
      messages: [],
    },
  };

  // Unconfirmed replace must be rejected
  const unconfirmedReplace = materializeCreativeBrainToTimeline({
    plan,
    compiledProject: compiled,
    existingItems: [unrelatedItem],
    existingLayers,
    existingCards: [existingCard],
    insertionMode: 'replace',
    confirmReplaceExisting: false,
  });
  assert.equal(unconfirmedReplace.status, 'confirmation_required', 'Replace without confirmation is refused');

  // Safe append onto non-empty timeline
  const applied = materializeCreativeBrainToTimeline({
    plan,
    compiledProject: compiled,
    projectId: '11111111-1111-4111-8111-111111111111',
    existingItems: [unrelatedItem],
    existingLayers,
    existingCards: [existingCard],
    existingScenes: [existingScene],
    existingSlots: { existing_slot_0: existingSlot },
    activePresetId: 'tiktok',
    aiMetadata: initialAiMeta,
    insertionMode: 'append',
  });

  assert.equal(applied.status, 'applied');
  assert.equal(applied.activePresetId, 'tiktok', 'Appending preserves existing project aspect ratio/preset');
  assert.equal(applied.appliedRange.startSec, 6, 'Appends cleanly after unrelated 6s clip');
  assert.equal(applied.appliedRange.endSec, 21, '3x5s scenes span 6s -> 21s');
  assert.deepEqual(applied.appliedSceneIds, ['cb_scene_1', 'cb_scene_2', 'cb_scene_3']);

  // Verify unrelated content & locked layer untouched
  const preservedUnrelated = applied.timelineItems.find((i) => i.id === 'unrelated_clip_1');
  assert.deepEqual(preservedUnrelated, unrelatedItem, 'Unrelated timeline item is byte-for-byte unchanged');
  assert.equal(applied.cards[0].id, 'existing_card_1');
  assert.equal(applied.scenes[0].sceneId, 'existing_scene_0');
  assert.ok(applied.assetSlots.existing_slot_0);
  assert.equal(
    applied.timelineItems.some((i) => i.layerId === 'locked-visual-layer'),
    false,
    'Locked layer receives zero new clips'
  );

  // Verify Scene 1 footage offset + transparent motion overlay + audio linkage
  const s1Visual = applied.timelineItems.find((i) => i.sceneId === 'cb_scene_1' && i.type === 'video');
  const s1Overlay = applied.timelineItems.find((i) => i.sceneId === 'cb_scene_1' && i.type === 'scene');
  const s1Voice = applied.timelineItems.find((i) => i.sceneId === 'cb_scene_1' && i.type === 'voice');
  const s1Sfx = applied.timelineItems.find((i) => i.sceneId === 'cb_scene_1' && i.type === 'sfx');
  const musicBed = applied.timelineItems.find((i) => i.type === 'music');

  assert.ok(s1Visual, 'Scene 1 produces editable video clip');
  assert.equal(s1Visual!.start, 6);
  assert.equal(s1Visual!.duration, 5);
  assert.equal(s1Visual!.mediaStartOffset, 4.5, 'Footage source offset preserved');
  assert.equal(s1Visual!.trimStart, 4.5);
  assert.equal(s1Visual!.trimEnd, 9.5);
  assert.equal(s1Visual!.metadata?.selectedAssetId, 'user_clip_1', 'Asset ID provenance preserved');
  assert.ok(s1Overlay?.motionGraphics, 'Scene 1 motion overlay preserved');
  assert.equal(s1Overlay!.motionGraphics!.backgroundType, 'transparent', 'Overlay uses transparent background over footage');
  assert.ok((s1Overlay!.layerIndex ?? 0) > (s1Visual!.layerIndex ?? 0), 'Overlay sits above base visual layer');
  assert.ok(s1Voice && s1Voice.blockId, 'Voice clip linked to StudioBlock');
  assert.ok(applied.cards.some((c) => c.id === s1Voice!.blockId), 'Matching StudioBlock created');
  assert.ok(s1Sfx && s1Sfx.start >= 6, 'SFX clip offset to scene start');
  assert.ok(musicBed && musicBed.start === 6 && musicBed.duration === 15, 'Music bed spans applied range');

  // Verify Scene 2 still image provenance & Scene 3 procedural motion
  const s2Visual = applied.timelineItems.find((i) => i.sceneId === 'cb_scene_2' && i.type === 'image');
  assert.ok(s2Visual, 'Scene 2 produces image clip');
  assert.equal(s2Visual!.start, 11);
  assert.equal(s2Visual!.duration, 5);
  assert.equal(s2Visual!.metadata?.provider, 'pixabay');
  assert.equal(s2Visual!.metadata?.providerAssetId, 'pix_9911');
  const s3Scene = applied.timelineItems.find((i) => i.sceneId === 'cb_scene_3' && i.type === 'scene');
  assert.ok(s3Scene?.motionGraphics, 'Scene 3 procedural motion graphics scene preserved');
  assert.equal(s3Scene!.start, 16);
  assert.equal(s3Scene!.duration, 5);

  // Verify zero visual or audio overlaps on any single layer
  for (const layer of applied.layers) {
    const sorted = [...layer.clips].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      assert.ok(
        sorted[i].start >= sorted[i - 1].start + sorted[i - 1].duration - 0.01,
        `Layer ${layer.id} has overlapping clips`
      );
    }
  }

  // Verify Contract traceability
  assert.equal(applied.creativePlanContract?.validation.valid, true);
  assert.equal(applied.creativePlanContract?.contract.scenes[0].timelineMapping?.items[0].sourceStartSec, 4.5);

  // Duplicate application prevention
  const duplicateRes = materializeCreativeBrainToTimeline({
    plan,
    compiledProject: compiled,
    existingItems: applied.timelineItems,
    existingLayers: applied.layers,
    existingCards: applied.cards,
    existingScenes: applied.scenes,
    existingSlots: applied.assetSlots,
    aiMetadata: applied.aiMetadata,
  });
  assert.equal(duplicateRes.status, 'duplicate_prevented', 'Repeated submission does not duplicate scenes');

  const deliberateReapply = materializeCreativeBrainToTimeline({
    plan,
    compiledProject: compiled,
    existingItems: applied.timelineItems,
    existingLayers: applied.layers,
    existingCards: applied.cards,
    existingScenes: applied.scenes,
    existingSlots: applied.assetSlots,
    aiMetadata: applied.aiMetadata,
    allowDuplicateReapply: true,
  });
  assert.equal(deliberateReapply.status, 'applied', 'Explicit deliberate re-apply works when requested');
  console.log('  [PASS] 4. Non-empty 3-scene append, offsets, layers, provenance, collisions, and duplicate prevention verified');

  // 4b. Verify all 8 UI readiness states
  assert.equal(
    evaluateCreativeBrainTimelineReadiness({ plan: null, compiledProject: null }).uiState,
    'no_plan'
  );
  assert.equal(
    evaluateCreativeBrainTimelineReadiness({
      plan,
      compiledProject: { ...compiled, sourcePlanId: 'mismatch' },
    }).uiState,
    'plan_generated'
  );
  assert.equal(
    evaluateCreativeBrainTimelineReadiness({ plan, compiledProject: compiled, isResolvingAssets: true }).uiState,
    'resolving_assets'
  );
  assert.equal(
    evaluateCreativeBrainTimelineReadiness({ plan, compiledProject: compiled }).uiState,
    'ready'
  );
  assert.equal(
    evaluateCreativeBrainTimelineReadiness({ plan, compiledProject: compiled, isApplying: true }).uiState,
    'applying'
  );
  assert.equal(
    evaluateCreativeBrainTimelineReadiness({
      plan,
      compiledProject: compiled,
      existingItems: applied.timelineItems,
      aiMetadata: applied.aiMetadata,
    }).uiState,
    'applied'
  );
  assert.equal(blockedReadiness.uiState, 'partially_applicable');
  assert.equal(
    evaluateCreativeBrainTimelineReadiness({
      plan,
      compiledProject: compiled,
      lastError: 'Simulated failure',
    }).uiState,
    'failed'
  );

  // 5. Stateful History Stack (Apply -> Normal Edit -> Undo -> Redo)
  type HistorySnap = {
    cards: StudioBlock[];
    videoTrackItems: TimelineItem[];
    layersState: TimelineLayer[];
    manualLayerCount: number;
    scenes: VideoSceneDefinition[];
    assetSlots: Record<string, AssetSlot>;
    activePresetId: string;
    creativePlanContract?: typeof applied.creativePlanContract;
    lastCreativeBrainApplication?: typeof applied.applicationRecord | null;
  };
  let studioState = {
    cards: [existingCard],
    videoTrackItems: [unrelatedItem],
    layersState: existingLayers,
    manualLayerCount: 2,
    scenes: [existingScene],
    assetSlots: { existing_slot_0: existingSlot } as Record<string, AssetSlot>,
    activePresetId: 'tiktok',
    aiMetadata: initialAiMeta,
  };
  const historyStack: { past: HistorySnap[]; present: HistorySnap; future: HistorySnap[] } = {
    past: [],
    present: {
      cards: studioState.cards,
      videoTrackItems: studioState.videoTrackItems,
      layersState: studioState.layersState,
      manualLayerCount: studioState.manualLayerCount,
      scenes: studioState.scenes,
      assetSlots: studioState.assetSlots,
      activePresetId: studioState.activePresetId,
      creativePlanContract: studioState.aiMetadata.creativePlanContract,
      lastCreativeBrainApplication: studioState.aiMetadata.lastCreativeBrainApplication ?? null,
    },
    future: [],
  };
  const pushSnap = (next: HistorySnap) => {
    historyStack.past.push(historyStack.present);
    historyStack.present = next;
    historyStack.future = [];
  };
  const applySnapToStudio = (snap: HistorySnap) => {
    studioState = {
      ...studioState,
      cards: snap.cards,
      videoTrackItems: snap.videoTrackItems,
      layersState: snap.layersState,
      manualLayerCount: snap.manualLayerCount,
      scenes: snap.scenes,
      assetSlots: snap.assetSlots,
      activePresetId: snap.activePresetId,
      aiMetadata: {
        ...studioState.aiMetadata,
        creativePlanContract: snap.creativePlanContract,
        lastCreativeBrainApplication: snap.lastCreativeBrainApplication ?? null,
      },
    };
  };
  const undo = () => {
    const prev = historyStack.past.pop();
    if (!prev) return;
    historyStack.future.unshift(historyStack.present);
    historyStack.present = prev;
    applySnapToStudio(prev);
  };
  const redo = () => {
    const next = historyStack.future.shift();
    if (!next) return;
    historyStack.past.push(historyStack.present);
    historyStack.present = next;
    applySnapToStudio(next);
  };

  // Apply -> 1 logical history step
  const appliedSnap: HistorySnap = {
    cards: applied.cards,
    videoTrackItems: applied.timelineItems,
    layersState: applied.layers,
    manualLayerCount: applied.manualLayerCount,
    scenes: applied.scenes,
    assetSlots: applied.assetSlots,
    activePresetId: applied.activePresetId,
    creativePlanContract: applied.creativePlanContract,
    lastCreativeBrainApplication: applied.applicationRecord ?? null,
  };
  pushSnap(appliedSnap);
  applySnapToStudio(appliedSnap);
  studioState.aiMetadata = applied.aiMetadata;
  assert.equal(studioState.scenes.length, 4);

  // Edit a generated Creative Brain item normally (trim duration & update volume) and verify round-trip
  const editedItems = studioState.videoTrackItems.map((item) =>
    item.id === s1Visual!.id ? { ...item, duration: 4.5, trimEnd: 9.0 } : item
  );
  const editedRoundTrip = flattenTimelineData(
    structureTimelineData(editedItems, studioState.manualLayerCount, studioState.activePresetId, studioState.layersState, {
      scenes: studioState.scenes,
      assetSlots: studioState.assetSlots,
    })
  );
  assert.equal(
    editedRoundTrip.items.find((i) => i.id === s1Visual!.id)?.duration,
    4.5,
    'Normal editing of generated Creative Brain clip persists cleanly'
  );

  // Undo -> restores exact pre-apply state while keeping Creative Brain plan revisitable
  undo();
  assert.deepEqual(studioState.videoTrackItems, [unrelatedItem], 'Undo restores exact original timeline items');
  assert.deepEqual(studioState.scenes, [existingScene], 'Undo restores exact original scenes');
  assert.equal(studioState.activePresetId, 'tiktok');
  assert.equal(studioState.aiMetadata.lastCreativeBrainApplication, null);
  assert.equal(studioState.aiMetadata.creativeProductionPlan?.planId, plan.planId, 'Creative Brain plan remains revisitable after Undo');

  // Redo -> restores all 3 generated scenes & contract
  redo();
  assert.equal(studioState.scenes.length, 4, 'Redo restores all 3 generated scenes + 1 original scene');
  assert.equal(studioState.aiMetadata.creativePlanContract?.contract.sourcePlanId, plan.planId);
  console.log('  [PASS] 5. All 8 UI states, normal clip edit, and stateful Undo/Redo verified');

  // 6. Save & Reload + CAS Conflict (409)
  const casMock = createInMemoryCasSqlRunner({
    timelineRevision: 2,
    layers: existingLayers,
    aiMetadata: initialAiMeta,
  });
  setProjectPersistenceSqlRunnerForTests(casMock.sqlRunner);
  try {
    const structured = structureTimelineData(
      applied.timelineItems,
      applied.manualLayerCount,
      applied.activePresetId,
      applied.layers,
      {
        scenes: applied.scenes,
        assetSlots: applied.assetSlots,
        styleTokens: applied.styleTokens,
        schemaRevision: '2.1',
      }
    );
    const saveOk = await saveTimelineWithCasAtomic({
      projectId: '11111111-1111-4111-8111-111111111111',
      expectedRevision: 2,
      timelineBlocks: structured,
      aiMetadataDelta: applied.aiMetadata,
    });
    assert.equal(saveOk.status, 'saved');
    assert.equal(saveOk.revision, 3);

    // Reload from persisted blocks_json
    const reloaded = parseTimelineFromBlocksJson(casMock.getState().blocksJson);
    assert.equal(reloaded.timelineRevision, 3);
    assert.equal(reloaded.scenes?.length, 4);
    assert.equal(
      reloaded.items.find((i) => i.sceneId === 'cb_scene_1' && i.type === 'video')?.mediaStartOffset,
      4.5
    );
    assert.equal(
      reloaded.aiMetadata?.creativePlanContract?.contract.sourcePlanId,
      plan.planId
    );
    assert.equal(
      reloaded.aiMetadata?.lastCreativeBrainApplication?.planApplicationKey,
      applied.applicationRecord?.planApplicationKey
    );

    // Stale revision conflict (expectedRevision = 1 behind server rev 3)
    const staleSave = await saveTimelineWithCasAtomic({
      projectId: '11111111-1111-4111-8111-111111111111',
      expectedRevision: 1,
      timelineBlocks: structureTimelineData([unrelatedItem], 1, 'tiktok', existingLayers),
    });
    assert.equal(staleSave.status, 'conflict', 'Stale revision returns 409 conflict without overwriting');
    if (staleSave.status === 'conflict') {
      assert.equal(staleSave.currentRevision, 3);
      const reconciled = parseConflictReconciliationState(staleSave);
      assert.equal(reloaded.items.length, reconciled.items.length);
    }
    console.log('  [PASS] 6. Save/Reload round-trip and CAS 409 conflict reconciliation verified');

    // 7. Ownership & Write Authorization
    const readOnlyCheck = evaluateCreativeBrainTimelineReadiness({
      plan,
      compiledProject: compiled,
      isWritable: false,
    });
    assert.equal(readOnlyCheck.canApply, false, 'Non-writable project disables Apply');
    const readOnlyMaterialize = materializeCreativeBrainToTimeline({
      plan,
      compiledProject: compiled,
      isWritable: false,
    });
    assert.equal(readOnlyMaterialize.status, 'forbidden');

    process.env.HASURA_GRAPHQL_URL = process.env.HASURA_GRAPHQL_URL || 'http://127.0.0.1:8080/v1/graphql';
    process.env.HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || 'test-admin-secret';
    process.env.HASURA_GRAPHQL_JWT_SECRET = JSON.stringify({
      type: 'HS256',
      key: 'test-jwt-secret-key-32-chars-minimum-1234',
    });

    const unauthReq = new NextRequest('http://localhost/api/project/save-timeline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: '11111111-1111-4111-8111-111111111111',
        blocksJson: structured,
        expectedRevision: 3,
      }),
    });
    const unauthRes = await saveTimelinePost(unauthReq);
    assert.equal(unauthRes.status, 401, 'Unauthenticated save-timeline request rejected 401');

    const nonOwnerToken = jwt.sign(
      {
        sub: '22222222-2222-4222-8222-222222222222',
        'https://hasura.io/jwt/claims': {
          'x-hasura-user-id': '22222222-2222-4222-8222-222222222222',
          'x-hasura-default-role': 'user',
          'x-hasura-allowed-roles': ['user'],
        },
      },
      'test-jwt-secret-key-32-chars-minimum-1234'
    );
    const http = require('node:http');
    const { EventEmitter } = require('node:events');
    const originalHttpRequest = http.request;
    http.request = ((_url: any, _opts: any, cb?: any) => {
      const callback = typeof _opts === 'function' ? _opts : cb;
      const req = new EventEmitter() as any;
      req.write = () => {};
      req.destroy = () => {};
      req.end = () => {
        const res = new EventEmitter() as any;
        res.statusCode = 200;
        res.headers = { 'content-type': 'application/json' };
        if (callback) callback(res);
        process.nextTick(() => {
          res.emit(
            'data',
            Buffer.from(
              JSON.stringify({
                data: {
                  Voice_Studio_projects_by_pk: {
                    id: '11111111-1111-4111-8111-111111111111',
                    user_id: '99999999-9999-4999-8999-999999999999',
                  },
                },
              })
            )
          );
          res.emit('end');
        });
      };
      return req;
    }) as typeof http.request;
    try {
      const nonOwnerReq = new NextRequest('http://localhost/api/project/save-timeline', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${nonOwnerToken}`,
        },
        body: JSON.stringify({
          projectId: '11111111-1111-4111-8111-111111111111',
          blocksJson: structured,
          expectedRevision: 3,
        }),
      });
      const nonOwnerRes = await saveTimelinePost(nonOwnerReq);
      assert.equal(nonOwnerRes.status, 403, 'Non-owner save-timeline request rejected 403');
    } finally {
      http.request = originalHttpRequest;
    }
    console.log('  [PASS] 7. Project ownership & write authorization enforced (401/403 & read-only guard)');
  } finally {
    setProjectPersistenceSqlRunnerForTests(null);
  }

  // Verify flattenTimelineData round-trip directly
  const flatCheck = flattenTimelineData(
    structureTimelineData(applied.timelineItems, applied.manualLayerCount, applied.activePresetId, applied.layers, {
      scenes: applied.scenes,
      assetSlots: applied.assetSlots,
      styleTokens: applied.styleTokens,
      schemaRevision: '2.1',
    })
  );
  assert.equal(flatCheck.scenes?.length, 4);

  console.log('\n----------------------------------------------------------------');
  console.log('  ALL 7 CREATIVE BRAIN -> NATIVE TIMELINE INTEGRATION GROUPS PASSED');
  console.log('  Paid External API Calls: 0 | Production DB Mutations: 0');
  console.log('----------------------------------------------------------------');
}

void runTests().catch((err) => {
  console.error('Integration suite failed:', err);
  process.exit(1);
});
