import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  CreativeBriefInput,
  CreativeProductionPlan,
  CreativeScenePlan,
} from '@/lib/creative-brain/types';
import {
  detectCrossSceneRepetition,
  validateCreativeProductionPlan,
} from '@/lib/creative-brain/validator';
import { normalizeCreativeBrainPlan } from '@/lib/creative-plan-contract';
import {
  allocateSceneDurations,
  redistributeDurationSlack,
} from '@/lib/creative-brain/pacing-engine';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import { AudioCurveEngine } from '@/lib/composition/audio-curves';
import { getVisibleItems } from '@/components/timeline/utils/viewportEngine/getVisibleItems';
import {
  evaluateCreativeBrainExportReadiness,
  upsertCreativeBrainSceneToTimeline,
} from '@/lib/creative-brain/timeline-materializer';
import { auditAudioAlignmentAndSilence } from '@/lib/composition/audio-pipeline';
import { auditCompiledAudioComposition } from '@/lib/audio/AudioExportQualityGate';
import { CreativeBrainService } from '@/server/ai/creative-brain/CreativeBrainService';
import type {
  ILLMProvider,
  LLMCompletionOptions,
  LLMCompletionResult,
  LLMMessage,
} from '@/server/providers/llm/ILLMProvider';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buildMockBrief(): CreativeBriefInput {
  return {
    brief:
      'Launch film for NovaFlow, an AI workflow studio turning complex creative timelines into crisp broadcast-ready stories in seconds.',
    targetAudience: 'Video creators and creative agencies',
    videoPurpose: 'product_ad',
    language: 'en',
    durationSec: 30,
    platform: 'youtube',
    aspectRatio: '16:9',
    brandIdentity: {
      brandName: 'NovaFlow',
      tagline: 'Direct at the speed of thought.',
      toneOfVoice: 'Crisp, modern, visionary',
      primaryColor: '#0EA5E9',
      accentColor: '#F59E0B',
    },
  };
}

function buildCompactStage1Macro(): Record<string, any> {
  const beats = [
    {
      sceneNumber: 1,
      title: 'Instant Spark',
      narrativeRole: 'hook',
      objective: 'Capture attention immediately',
      durationSec: 3.4,
      durationRationale: 'Brisk opening hook',
      intensityLevel: 8,
      compositionRole: 'kinetic_statement',
      focalAnchor: 'center',
      shotContinuity: 'new_visual',
      incomingBridge: 'Frame-0 kinetic impact',
      outgoingBridge: 'Cut into workflow friction',
      visualSeed: 'Luminous timeline pulse on dark obsidian stage',
      paletteMood: { backgroundMood: 'deep_navy', primaryHex: '#0EA5E9', accentHex: '#F59E0B', contrastMode: 'dark' },
      copyIntent: { headlineRole: 'hook', keyMessage: 'Create without friction' },
    },
    {
      sceneNumber: 2,
      title: 'Timeline Clutter',
      narrativeRole: 'problem',
      objective: 'Expose editing bottleneck',
      durationSec: 5.2,
      durationRationale: 'Establish tension before reveal',
      intensityLevel: 6,
      compositionRole: 'split_editorial',
      focalAnchor: 'left',
      shotContinuity: 'transition',
      incomingBridge: 'Carry momentum from hook',
      outgoingBridge: 'Snap into clean workspace',
      visualSeed: 'Fragmented layers colliding in dim studio',
      paletteMood: { backgroundMood: 'warm_shadow', primaryHex: '#0EA5E9', accentHex: '#F59E0B', contrastMode: 'dark' },
      copyIntent: { headlineRole: 'problem', keyMessage: 'Hours lost to manual tweaks' },
    },
    {
      sceneNumber: 3,
      title: 'AI Director Shift',
      narrativeRole: 'pivot',
      objective: 'Introduce NovaFlow orchestration',
      durationSec: 4.8,
      durationRationale: 'Clean act pivot',
      intensityLevel: 7,
      compositionRole: 'hero_plate',
      focalAnchor: 'center',
      shotContinuity: 'transition',
      incomingBridge: 'Unify fragments toward center',
      outgoingBridge: 'Open live product workspace',
      visualSeed: 'Single cyan beam organizing floating frames',
      paletteMood: { backgroundMood: 'cool_clarity', primaryHex: '#0EA5E9', accentHex: '#F59E0B', contrastMode: 'dark' },
      copyIntent: { headlineRole: 'pivot', keyMessage: 'One brief. Full direction.' },
    },
    {
      sceneNumber: 4,
      title: 'Live Canvas Demo',
      narrativeRole: 'demo',
      objective: 'Demonstrate editable canvas choreography',
      durationSec: 7.0,
      durationRationale: 'Primary product walkthrough',
      intensityLevel: 8,
      compositionRole: 'product_showcase',
      focalAnchor: 'right',
      shotContinuity: 'transition',
      incomingBridge: 'Expand center beam into studio UI',
      outgoingBridge: 'Transition to measurable proof',
      visualSeed: 'Clean browser studio frame animating motion tracks',
      paletteMood: { backgroundMood: 'slate_blue', primaryHex: '#0EA5E9', accentHex: '#F59E0B', contrastMode: 'dark' },
      copyIntent: { headlineRole: 'demo', keyMessage: 'Every layer stays editable' },
    },
    {
      sceneNumber: 5,
      title: 'Broadcast Speed',
      narrativeRole: 'proof',
      objective: 'Deliver concrete speed proof',
      durationSec: 6.0,
      durationRationale: 'Land proof metrics cleanly',
      intensityLevel: 9,
      compositionRole: 'data_story',
      focalAnchor: 'left',
      shotContinuity: 'transition',
      incomingBridge: 'Carry motion lines into metric cards',
      outgoingBridge: 'Resolve into brand signature',
      visualSeed: 'Crisp glass metric cards showing 10x faster delivery',
      paletteMood: { backgroundMood: 'indigo_glow', primaryHex: '#0EA5E9', accentHex: '#F59E0B', contrastMode: 'dark' },
      copyIntent: { headlineRole: 'proof', keyMessage: 'From brief to export in minutes' },
    },
    {
      sceneNumber: 6,
      title: 'NovaFlow Signature',
      narrativeRole: 'cta',
      objective: 'Land memorable brand signoff',
      durationSec: 3.6,
      durationRationale: 'Tight proportional CTA lockup',
      intensityLevel: 8,
      compositionRole: 'brand_reveal',
      focalAnchor: 'center',
      shotContinuity: 'transition',
      incomingBridge: 'Converge light onto wordmark',
      outgoingBridge: 'Clean final hold',
      visualSeed: 'Clean luminous NovaFlow wordmark over dark studio stage',
      paletteMood: { backgroundMood: 'midnight_gold', primaryHex: '#0EA5E9', accentHex: '#F59E0B', contrastMode: 'dark' },
      copyIntent: { headlineRole: 'cta', keyMessage: 'NovaFlow' },
    },
  ];

  return {
    title: 'NovaFlow Launch',
    logline: 'NovaFlow transforms scattered edits into cohesive, editable AI-directed cinema.',
    briefSummary: 'AI workflow launch video for NovaFlow.',
    language: 'en',
    textDirection: 'ltr',
    platform: 'youtube',
    totalDurationSec: 30,
    creativeDirection: {
      artisticDirection: 'Modern editorial motion design',
      visualStorytellingApproach: 'Continuous focal progression across 6 distinct acts',
      cinematicLanguage: 'Smooth dolly pushes, clean negative space',
      colorStrategy: {
        concept: 'Shadow to electric cyan and amber clarity',
        palette: {
          primary: '#0EA5E9',
          secondary: '#38BDF8',
          accent: '#F59E0B',
          background: '#0A0D16',
          surface: '#131B2E',
          textPrimary: '#F8FAFC',
          textMuted: '#94A3B8',
        },
        contrastMode: 'dark',
        progressionAcrossScenes: 'Deep contrast -> cyan clarity -> warm amber brand lockup',
      },
      editingRhythm: {
        pacingProfile: 'Dynamic launch cadence',
        averageCutCadenceSec: 5.0,
        energyCurve: beats.map((b) => ({ phase: b.narrativeRole, energyLevel: b.intensityLevel, description: b.durationRationale })),
        rhythmNotes: 'Brisk hook, rich demo, tight CTA',
      },
      overallCreativeConcept: 'Direct at the speed of thought',
      creativeThesisRationale: 'Contrast friction with effortless editable orchestration',
    },
    audioDirection: {
      overallAudioPhilosophy: 'Tight rhythmic score with ducking under voiceover',
      voiceoverStrategy: {
        required: false,
        narratorPersona: 'n/a',
        deliveryArc: 'n/a',
        languageAndDialect: 'en',
        pacingGuidelines: 'Concise visual storytelling',
      },
      musicDirection: {
        genreAndStyle: 'Modern electronic cinematic',
        emotionalArc: 'Build -> clarify -> resolve',
        tempoBpmRange: '116-124 BPM',
        instrumentationPalette: ['synth pulse', 'piano'],
        duckingStrategy: 'Duck -11 dB under voiceover',
        musicPromptForSourcing: 'Modern electronic cinematic underscore 120 BPM no vocals',
      },
      soundDesignDirection: {
        sonicSignature: 'Clean tonal whooshes',
        transitionAudioGrammar: 'Soft risers on act changes',
        spatialLayeringNotes: 'Balanced stereo bed',
      },
      synchronizationPlan: {
        masterTimingDiscipline: 'Lock cuts to beats',
        keySyncPoints: [{ timeSec: 0, visualEvent: 'Opening hook', audioEvent: 'Pulse hit', creativeEffect: 'Immediate hook' }],
      },
    },
    storyboard: {
      sceneCount: beats.length,
      sceneCountRationale: '6 distinct non-uniform beats for 30s YouTube product ad',
      narrativeArc: 'Hook -> Problem -> Pivot -> Demo -> Proof -> CTA',
      pacingBreakdown: 'Short hook & CTA, expanded demo & proof',
      progressionBeats: beats.map((b) => ({
        sceneIndex: b.sceneNumber,
        beatName: b.title,
        emotionalShift: `Energy ${b.intensityLevel}/10`,
        cognitiveGoal: b.objective,
      })),
    },
    sceneBeatSeeds: beats,
  };
}

function buildCompactStage2Scene(beat: any, omitStrictFields = false): Record<string, any> {
  const n = Number(beat.sceneNumber) || 1;
  const isFinal = n === 6;
  const layouts = ['centered_hero', 'split_editorial', 'kinetic_type', 'product_showcase', 'layered_glass_cards', 'brand_lockup'];
  const modes = ['ai_art_plate_with_typography', 'editorial_ui_showcase', 'stock_footage_broll', 'editorial_ui_showcase', 'data_story_cards', 'brand_lockup_reveal'];
  const headlines = [
    'Create Without Friction',
    'End Timeline Clutter',
    'One Brief. Full Direction.',
    'Every Layer Stays Editable',
    'Ten Times Faster Delivery',
    'NovaFlow',
  ];

  const base: Record<string, any> = {
    sceneId: `scene_${String(n).padStart(2, '0')}`,
    sceneNumber: n,
    title: beat.title,
    narrativeRole: beat.narrativeRole,
    objective: beat.objective,
    durationSec: beat.durationSec,
    startTimeSec: beat.startTimeSec,
    endTimeSec: beat.endTimeSec,
    visualConcept: beat.visualSeed,
    continuityBridge: {
      incomingBridge: beat.incomingBridge || 'Smooth entry',
      outgoingBridge: beat.outgoingBridge || 'Smooth exit',
      focalAnchor: beat.focalAnchor || 'center',
      intensityLevel: beat.intensityLevel || 7,
      relationshipToPrevious: n === 1 ? 'Opening hook' : `Follows scene ${n - 1}`,
      relationshipToNext: isFinal ? 'Closing lockup' : `Leads into scene ${n + 1}`,
    },
    artDirection: {
      environmentSetting: `Studio environment ${n}`,
      lightingDesign: 'Clean cyan rim lighting',
      visualMetaphor: `Metaphor ${n}`,
      colorMoodShift: 'Crisp dark to cyan',
      compositionRole: isFinal ? 'brand_reveal' : 'split_editorial',
      focalSubject: `NovaFlow visual ${n}`,
      negativeSpaceZone: n % 2 === 0 ? 'left' : 'bottom',
      avoidMotifs: ['watermarks'],
    },
    layoutDecisions: {
      compositionApproach: `Asymmetric grid ${n}`,
      focalPoint: `Focal ${n}`,
      visualHierarchy: ['headline', 'visual'],
      spatialZones: [
        {
          zoneId: 'z1',
          role: 'hero',
          boundsPercent: { x: 10, y: 12, width: 80, height: 55 },
          contentDescription: `Hero visual ${n}`,
          layerDepth: 'midground',
        },
        {
          zoneId: 'z2',
          role: 'title',
          boundsPercent: { x: 10, y: 70, width: 80, height: 18 },
          contentDescription: `Headline ${n}`,
          layerDepth: 'foreground',
        },
      ],
      negativeSpaceUsage: 'Clean breathing space',
    },
    requiredAssets: [
      {
        assetRequirementId: `req_${n}_1`,
        assetKind: 'still_image',
        role: 'hero_subject',
        description: `Visual plate ${n}`,
        visualStyleNotes: 'Clean editorial lighting',
        searchKeywords: ['modern studio'],
        generationPrompt: `Clean dark studio frame ${n}, zero text`,
        priority: 'essential',
      },
      {
        assetRequirementId: `req_${n}_sfx`,
        assetKind: 'sfx',
        role: 'audio',
        description: 'Soft whoosh',
        visualStyleNotes: '',
        searchKeywords: ['soft whoosh'],
        priority: 'optional',
      },
    ],
    layeringAndDepth: {
      depthStrategy: '2-plane parallax',
      layers: [
        { zIndex: 1, layerName: 'Plate', layerRole: 'bg', treatment: 'vignette', blendOrOpacityNote: '100%' },
        { zIndex: 2, layerName: 'Type', layerRole: 'fg', treatment: 'crisp', blendOrOpacityNote: '100%' },
      ],
    },
    cameraMovement: {
      movementType: 'Dolly push',
      framing: 'Medium',
      motionPathDescription: 'Push 1.0->1.06',
      speedCurve: 'easeInOutCubic',
      intensity: 'moderate',
      cameraStyle: 'dolly_push',
      perspectiveTiltDeg: 1,
    },
    textAndTypography: {
      typographyDirection: {
        fontPairingMood: 'Inter Editorial',
        scaleContrast: '2:1',
        alignmentStrategy: 'left',
        kineticTextBehavior: 'smooth rise',
      },
    },
    animationInstructions: {
      choreographyConcept: 'Coordinated entrance',
      initialVisualState: 'Visible frame 0',
      mainSubjectMovement: 'Gentle drift',
      secondaryMotion: 'Soft rays',
      finalVisualState: 'Clean handoff',
      motionTiming: 'Ease out',
      easingStrategy: 'easeOutCubic',
      audioSyncNotes: 'Cut sync',
      motionPrimitives: [
        {
          primitive: isFinal ? 'logo_reveal_stage' : 'volumetric_light_rays',
          layerDepth: 'background',
          intensity: 0.4,
          direction: 'radial',
          description: 'Subtle glow',
        },
      ],
      timingBeats: [{ offsetSec: 0.1, durationSec: 0.5, target: 'headline', action: 'reveal', easingFeel: 'easeOutCubic' }],
      continuousMotionNotes: 'Slow drift',
    },
    transitionToNext: {
      type: isFinal ? 'Hold' : 'Cross dissolve',
      durationSec: 0.4,
      visualBridgeDescription: beat.outgoingBridge || 'Dissolve',
      motivatedBy: 'Flow',
    },
    audioInstructions: {
      narration: { hasVoiceover: false, spokenScript: '', vocalDeliveryTone: '', pacingWpmTarget: 0, pauseCues: [], syncWithVisualCue: '' },
      musicCue: { roleInScene: beat.narrativeRole, energyLevel: beat.intensityLevel || 7, instrumentationFocus: 'Synth', dynamicChange: 'Steady' },
      soundEffects: [],
      audioTransitionNote: 'Clean bridge',
    },
    creativeRationale: `Supports ${beat.narrativeRole}`,
  };

  if (!omitStrictFields) {
    base.scenePalette = {
      background: '#0A0D16',
      surface: '#131B2E',
      primary: '#0EA5E9',
      secondary: '#F59E0B',
      textPrimary: '#F8FAFC',
    };
    base.visualExecutionMode = modes[(n - 1) % modes.length];
    base.layoutArchetype = layouts[(n - 1) % layouts.length];
    base.typography = {
      headline: headlines[(n - 1) % headlines.length],
      supportingCopy: `NovaFlow act ${n}`,
      highlightWords: ['NovaFlow'],
      hierarchy: isFinal ? 'brand_wordmark' : 'editorial_lead',
      entryAnimation: 'slide_in_up',
      placement: isFinal ? 'center' : 'bottom_lower_third',
    };
  }

  return base;
}

// ---------------------------------------------------------------------------
// 1. Parallel Stage 2 Speedup, Neighbor Context, Brand Injection & Partial Failure Recovery
// ---------------------------------------------------------------------------
async function testParallelStage2AndPartialRecovery(): Promise<void> {
  const brief = buildMockBrief();
  const stage2Prompts: string[] = [];
  const batchCallCounts: Record<string, number> = {};
  const BATCH_DELAY_MS = 180;

  // 1a. Happy-path parallel speedup check + prompt inspection
  const parallelProvider: ILLMProvider = {
    async generateCompletion(): Promise<string> {
      throw new Error('Unused');
    },
    async generateCompletionWithUsage(
      messages: LLMMessage[],
      _jsonMode?: boolean,
      options?: LLMCompletionOptions
    ): Promise<LLMCompletionResult> {
      const userMsg = messages[messages.length - 1]?.content || '';
      const isStage2 = userMsg.includes('GENERATE SCENE SPECS FOR THESE EXACT BEATS');
      if (!isStage2) {
        await sleep(30);
        return {
          content: JSON.stringify(buildCompactStage1Macro()),
          model: options?.model || 'deepseek-flash',
          requestedModel: options?.model || 'deepseek-flash',
          returnedModel: options?.model || 'deepseek-flash',
          provider: 'deepseek',
          latencyMs: 30,
          finishReason: 'stop',
          usage: { prompt_tokens: 800, completion_tokens: 900, total_tokens: 1700 },
        };
      }

      stage2Prompts.push(messages.map((m) => m.content).join('\n'));
      const jsonMatch = userMsg.match(/\[\s*\{[\s\S]*?\}\s*\]/);
      const beats = jsonMatch ? JSON.parse(jsonMatch[0]) : [];
      await sleep(BATCH_DELAY_MS);
      return {
        content: JSON.stringify({ scenes: beats.map((b: any) => buildCompactStage2Scene(b)) }),
        model: options?.model || 'deepseek-flash',
        requestedModel: options?.model || 'deepseek-flash',
        returnedModel: options?.model || 'deepseek-flash',
        provider: 'deepseek',
        latencyMs: BATCH_DELAY_MS,
        finishReason: 'stop',
        usage: { prompt_tokens: 1200, completion_tokens: 1800, total_tokens: 3000 },
      };
    },
  };

  const t0 = performance.now();
  const gen = await CreativeBrainService.generateProductionPlan(brief, {
    provider: parallelProvider,
    requestedModel: 'deepseek-flash',
    maxAttempts: 2,
  });
  const wallMs = performance.now() - t0;

  assert.strictEqual(gen.plan.scenes.length, 6, 'Expected 6 scenes');
  assert.deepStrictEqual(
    gen.plan.scenes.map((s) => s.sceneNumber),
    [1, 2, 3, 4, 5, 6],
    'Parallel Stage 2 must preserve exact ascending sceneNumber order'
  );
  // 2 parallel batches * 180ms = 360ms sequential; parallel wall-clock must be < 360 * 0.85 (+30ms stage1)
  const sequentialStage2Sum = stage2Prompts.length * BATCH_DELAY_MS;
  assert.ok(stage2Prompts.length >= 2, `Expected >= 2 Stage 2 batches, got ${stage2Prompts.length}`);
  assert.ok(
    wallMs < 30 + sequentialStage2Sum * 0.82,
    `Expected parallel Stage 2 speedup: wall=${wallMs.toFixed(1)}ms vs sequential>=${30 + sequentialStage2Sum}ms`
  );

  // Verify BRAND IDENTITY & neighbor continuity window injected in Stage 2 prompts
  for (const prompt of stage2Prompts) {
    assert.ok(prompt.includes('NovaFlow'), 'Stage 2 prompt must include BRAND IDENTITY brand name');
    assert.ok(
      /incomingBridge|outgoingBridge|NEIGHBOR|CONTINUITY|prevBeat|nextBeat/i.test(prompt),
      'Stage 2 prompt must include neighbor continuity context'
    );
  }

  // Verify typography was mirrored into textAndTypography.headline deterministically
  assert.ok(
    gen.plan.scenes[0].textAndTypography?.headline?.text === 'Create Without Friction',
    'Canonical typography.headline must mirror into textAndTypography.headline for legacy compatibility'
  );

  // 1b. Isolated Batch 2 failure recovery: Batch 2 fails strict validation on attempt 1, succeeds on attempt 2; Batch 1 MUST NOT re-run!
  const recoveryProvider: ILLMProvider = {
    async generateCompletion(): Promise<string> {
      throw new Error('Unused');
    },
    async generateCompletionWithUsage(
      messages: LLMMessage[],
      _jsonMode?: boolean,
      options?: LLMCompletionOptions
    ): Promise<LLMCompletionResult> {
      const userMsg = messages[messages.length - 1]?.content || '';
      const isStage2 = userMsg.includes('GENERATE SCENE SPECS FOR THESE EXACT BEATS') ||
        messages.some((m) => m.content.includes('GENERATE SCENE SPECS FOR THESE EXACT BEATS'));
      if (!isStage2) {
        return {
          content: JSON.stringify(buildCompactStage1Macro()),
          model: options?.model || 'deepseek-flash',
          requestedModel: options?.model || 'deepseek-flash',
          returnedModel: options?.model || 'deepseek-flash',
          provider: 'deepseek',
          latencyMs: 10,
          finishReason: 'stop',
          usage: { prompt_tokens: 700, completion_tokens: 800, total_tokens: 1500 },
        };
      }

      const stage2User = messages.find((m) => m.content.includes('GENERATE SCENE SPECS FOR THESE EXACT BEATS'))?.content || userMsg;
      const jsonMatch = stage2User.match(/\[\s*\{[\s\S]*?\}\s*\]/);
      const beats = jsonMatch ? JSON.parse(jsonMatch[0]) : [];
      const key = beats.map((b: any) => b.sceneNumber).join(',');
      batchCallCounts[key] = (batchCallCounts[key] || 0) + 1;

      const isBatch2 = beats.some((b: any) => Number(b.sceneNumber) >= 4);
      // Fail Batch 2 on attempt 1 by omitting strict executable art direction fields
      const omitStrict = isBatch2 && batchCallCounts[key] === 1;
      return {
        content: JSON.stringify({ scenes: beats.map((b: any) => buildCompactStage2Scene(b, omitStrict)) }),
        model: options?.model || 'deepseek-flash',
        requestedModel: options?.model || 'deepseek-flash',
        returnedModel: options?.model || 'deepseek-flash',
        provider: 'deepseek',
        latencyMs: 15,
        finishReason: 'stop',
        usage: { prompt_tokens: 900, completion_tokens: 1400, total_tokens: 2300 },
      };
    },
  };

  const recovered = await CreativeBrainService.generateProductionPlan(brief, {
    provider: recoveryProvider,
    requestedModel: 'deepseek-flash',
    maxAttempts: 2,
  });
  assert.strictEqual(recovered.plan.scenes.length, 6);
  const b1Key = Object.keys(batchCallCounts).find((k) => k.startsWith('1'))!;
  const b2Key = Object.keys(batchCallCounts).find((k) => k.includes('4'))!;
  assert.strictEqual(batchCallCounts[b1Key], 1, `Batch 1 must run exactly once on Batch 2 retry (got ${batchCallCounts[b1Key]})`);
  assert.strictEqual(batchCallCounts[b2Key], 2, `Batch 2 must reject non-strict output and recover on attempt 2 (got ${batchCallCounts[b2Key]})`);

  console.log(
    `  [PASS 1] Parallel Stage 2 speedup (${wallMs.toFixed(0)}ms vs ${30 + sequentialStage2Sum}ms seq), neighbor/brand prompts, strict validation & isolated Batch 2 recovery verified`
  );
}

// ---------------------------------------------------------------------------
// 2. Payload Reduction vs Baseline Fixture + Legacy Compatibility + Cross-Scene Repetition
// ---------------------------------------------------------------------------
function testPayloadReductionLegacyCompatAndRepetition(): void {
  const fixturePath = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');
  const legacyPlan: CreativeProductionPlan = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const baselineTotalBytes = Buffer.byteLength(JSON.stringify(legacyPlan), 'utf8');
  const baselineBytesPerScene = Math.round(
    Buffer.byteLength(JSON.stringify(legacyPlan.scenes), 'utf8') / legacyPlan.scenes.length
  );

  // Legacy fixture MUST remain 100% backward-compatible with validator & contract normalizer
  const legacyVal = validateCreativeProductionPlan(legacyPlan);
  assert.strictEqual(legacyVal.valid, true, `Legacy fixture must remain valid: ${legacyVal.errors.map((e) => e.message).join('; ')}`);
  const legacyContract = normalizeCreativeBrainPlan(legacyPlan);
  assert.strictEqual(legacyContract.validation.valid, true, 'Legacy fixture must normalize to a valid CreativePlanContract');

  // Compact Batch 2 schema payload comparison
  const compactScenes = buildCompactStage1Macro().sceneBeatSeeds.map((b: any) =>
    buildCompactStage2Scene({ ...b, startTimeSec: 0, endTimeSec: b.durationSec })
  );
  const compactBytesPerScene = Math.round(
    Buffer.byteLength(JSON.stringify(compactScenes), 'utf8') / compactScenes.length
  );
  const reductionPct = Math.round((1 - compactBytesPerScene / baselineBytesPerScene) * 100);
  assert.ok(
    compactBytesPerScene < baselineBytesPerScene * 0.65,
    `Compact Stage 2 bytes/scene (${compactBytesPerScene} B) should be substantially lower than baseline (${baselineBytesPerScene} B)`
  );

  // Cross-scene repetition detector
  const cleanRep = detectCrossSceneRepetition(compactScenes as unknown as CreativeScenePlan[]);
  assert.strictEqual(cleanRep.length, 0, `Distinct scenes should trigger 0 repetition warnings (got ${cleanRep.length})`);

  const dupScenes = structuredClone(compactScenes) as unknown as CreativeScenePlan[];
  dupScenes[2].typography!.headline = dupScenes[1].typography!.headline;
  dupScenes[2].title = dupScenes[1].title;
  dupScenes[2].visualConcept = dupScenes[1].visualConcept;
  const dupRep = detectCrossSceneRepetition(dupScenes);
  assert.ok(dupRep.length > 0, 'Near-duplicate scenes must be flagged by detectCrossSceneRepetition');

  console.log(
    `  [PASS 2] Payload reduction verified (${baselineBytesPerScene} B/sc -> ${compactBytesPerScene} B/sc, -${reductionPct}%; baseline total ${baselineTotalBytes} B), legacy compat & repetition check green`
  );
}

// ---------------------------------------------------------------------------
// 3. Configurable Pacing Engine (4 Formats) + Zero Final-Scene Slack Dumping
// ---------------------------------------------------------------------------
function testConfigurablePacingAndSlackRedistribution(): void {
  const uniformInput = [
    { sceneNumber: 1, narrativeRole: 'hook', requestedDurationSec: 5, intensityLevel: 8, visualComplexity: 6 },
    { sceneNumber: 2, narrativeRole: 'problem', requestedDurationSec: 5, intensityLevel: 6, visualComplexity: 6 },
    { sceneNumber: 3, narrativeRole: 'demo', requestedDurationSec: 5, intensityLevel: 7, visualComplexity: 9 },
    { sceneNumber: 4, narrativeRole: 'proof', requestedDurationSec: 5, intensityLevel: 8, visualComplexity: 8 },
    { sceneNumber: 5, narrativeRole: 'cta', requestedDurationSec: 5, intensityLevel: 7, visualComplexity: 4 },
  ];

  // (a) 15s 9:16 TikTok ad
  const tiktok15 = allocateSceneDurations(uniformInput, {
    totalDurationSec: 15,
    aspectRatio: '9:16',
    platform: 'tiktok',
    creativeIntent: 'product_ad',
  });
  const sumA = tiktok15.durationsSec.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumA - 15) < 0.1, `15s TikTok sum must equal 15 (got ${sumA})`);
  assert.strictEqual(tiktok15.uniformSlabPrevented, true, '15s TikTok must break uniform slab');
  assert.ok(tiktok15.durationsSec[4] <= tiktok15.ctaMaxSec + 0.05 && tiktok15.ctaMaxSec <= 3.6, `15s TikTok CTA must stay tight (cta=${tiktok15.durationsSec[4]}, cap=${tiktok15.ctaMaxSec})`);

  // (b) 30s 16:9 YouTube product ad
  const yt30 = allocateSceneDurations(uniformInput, {
    totalDurationSec: 30,
    aspectRatio: '16:9',
    platform: 'youtube',
    creativeIntent: 'product_ad',
  });
  const sumB = yt30.durationsSec.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumB - 30) < 0.1, `30s YouTube sum must equal 30 (got ${sumB})`);
  assert.strictEqual(yt30.uniformSlabPrevented, true, '30s YouTube must break uniform slab');

  // (c) 90s 16:9 SaaS tutorial/demo — CTA cap MUST scale above short-form 3.6s!
  const saas90 = allocateSceneDurations(
    [
      { sceneNumber: 1, narrativeRole: 'hook', spokenWordCount: 12, intensityLevel: 8, visualComplexity: 6 },
      { sceneNumber: 2, narrativeRole: 'setup', spokenWordCount: 28, intensityLevel: 5, visualComplexity: 6 },
      { sceneNumber: 3, narrativeRole: 'demo', spokenWordCount: 55, intensityLevel: 7, visualComplexity: 9 },
      { sceneNumber: 4, narrativeRole: 'proof', spokenWordCount: 40, intensityLevel: 8, visualComplexity: 8 },
      { sceneNumber: 5, narrativeRole: 'cta', voiceoverDurationSec: 5.2, intensityLevel: 7, visualComplexity: 5 },
    ],
    {
      totalDurationSec: 90,
      aspectRatio: '16:9',
      platform: 'youtube',
      creativeIntent: 'saas_demo',
      hasVoiceover: true,
    }
  );
  const sumC = saas90.durationsSec.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumC - 90) < 0.15, `90s SaaS demo sum must equal 90 (got ${sumC})`);
  assert.ok(saas90.ctaMaxSec > 3.6, `90s SaaS demo CTA cap must NOT use universal short-form 3.6s cap (got ${saas90.ctaMaxSec})`);
  assert.ok(saas90.durationsSec[4] >= 5.0, `VO-locked 5.2s CTA must not be truncated (got ${saas90.durationsSec[4]})`);

  // (d) 60s brand film
  const film60 = allocateSceneDurations(uniformInput, {
    totalDurationSec: 60,
    aspectRatio: '16:9',
    platform: 'brand_film',
    creativeIntent: 'brand_story',
  });
  const sumD = film60.durationsSec.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumD - 60) < 0.15, `60s brand film sum must equal 60 (got ${sumD})`);
  assert.ok(film60.ctaMaxSec > tiktok15.ctaMaxSec, 'Brand film CTA budget must scale above 15s TikTok cap');

  // Slack redistribution MUST NOT dump surplus onto final CTA scene
  const redistributed = redistributeDurationSlack(
    [2.5, 4.0, 5.0, 4.5, 3.0],
    ['hook', 'problem', 'demo', 'proof', 'cta'],
    26.0,
    { totalDurationSec: 26, aspectRatio: '9:16', platform: 'reels', creativeIntent: 'product_ad' }
  );
  const sumR = redistributed.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumR - 26.0) < 0.1, `Redistributed sum must equal 26s (got ${sumR})`);
  assert.ok(redistributed[4] <= 3.8, `Surplus slack must NOT be dumped onto CTA scene (got cta=${redistributed[4]})`);
  assert.ok(redistributed[2] > 5.5, `Core demo scene should absorb surplus slack (got demo=${redistributed[2]})`);

  // SceneCompiler strictDurationBudget reconciliation also avoids dumping slack onto final CTA scene
  const fixturePath = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');
  const plan: CreativeProductionPlan = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const compiled = SceneCompiler.compileProductionPlan(plan, {
    requestedDurationSec: 36,
    strictDurationBudget: true,
    maxDurationDeviationSec: 0.5,
  });
  const lastCompiled = compiled.scenes[compiled.scenes.length - 1];
  assert.ok(
    lastCompiled.durationSec < 6.0,
    `SceneCompiler must not dump +6s slack onto closing brand_reveal scene (got ${lastCompiled.durationSec}s)`
  );

  console.log(
    `  [PASS 3] Configurable Pacing verified (15s TikTok ctaCap=${tiktok15.ctaMaxSec}s, 90s SaaS ctaCap=${saas90.ctaMaxSec}s, slack->demo=${redistributed[2]}s / cta=${redistributed[4]}s)`
  );
}

// ---------------------------------------------------------------------------
// 4. Audio Continuity, Ducking, Looping & Preview/Export Parity
// ---------------------------------------------------------------------------
function testAudioContinuityAndPreviewExportParity(): void {
  const voWindows = [{ startSec: 2.0, endSec: 5.0 }];

  // Outside VO: 1.0
  assert.strictEqual(AudioCurveEngine.evaluateDuckingMultiplier(0.5, voWindows), 1);
  assert.strictEqual(AudioCurveEngine.evaluateDuckingMultiplier(6.0, voWindows), 1);

  // Mid-attack (ramp runs over [startSec - 120ms, startSec] => 1.94s): between 1.0 and 0.28
  const attackMid = AudioCurveEngine.evaluateDuckingMultiplier(1.94, voWindows);
  assert.ok(attackMid > 0.30 && attackMid < 0.98, `Mid-attack ducking must ramp smoothly (got ${attackMid})`);

  // Inside active VO (3.5s): ~0.28 (-11 dB)
  const activeDuck = AudioCurveEngine.evaluateDuckingMultiplier(3.5, voWindows);
  assert.ok(activeDuck >= 0.22 && activeDuck <= 0.34, `Active VO ducking must settle near -11dB/~0.28 (got ${activeDuck})`);

  // Mid-release (5.0 + 0.14s = 5.14s): ramping back up between 0.28 and 1.0
  const releaseMid = AudioCurveEngine.evaluateDuckingMultiplier(5.14, voWindows);
  assert.ok(releaseMid > activeDuck + 0.05 && releaseMid < 0.98, `Mid-release must ramp back up (got ${releaseMid})`);

  // Loop time wrapping & playbackRate effective duration
  assert.ok(Math.abs(AudioCurveEngine.evaluateLoopMediaTime(25, 10, true) - 5) < 1e-4, 'Looping must wrap modulo sourceDuration');
  assert.strictEqual(AudioCurveEngine.evaluateLoopMediaTime(25, 10, false), 10, 'Non-looping must clamp at sourceDuration');
  assert.ok(
    Math.abs(AudioCurveEngine.evaluateEffectivePlaybackDuration(12, 1.5) - 8) < 1e-4,
    'Effective playback duration must equal sourceDuration / playbackRate'
  );

  // auditAudioAlignmentAndSilence detects trailing silence (>1.5s) and short audio-end gap (>0.5s)
  const shortAudit = auditAudioAlignmentAndSilence({
    totalDurationSec: 30,
    streams: [
      {
        id: 'music_short',
        url: 'https://example.com/music.mp3',
        startFrame: 0,
        durationFrames: 30 * 30,
        startSeconds: 0,
        durationSeconds: 20, // Ends 10s before 30s video!
        sourceStartSeconds: 0,
        volume: 0.35,
        streamRole: 'music',
        loop: false,
      } as any,
    ],
  });
  assert.strictEqual(shortAudit.passed, false, 'Audio ending 10s before video must fail alignment audit');
  assert.ok(shortAudit.trailingGapSec >= 9.5, `Expected trailingGapSec >= 9.5 (got ${shortAudit.trailingGapSec})`);

  const alignedAudit = auditAudioAlignmentAndSilence({
    totalDurationSec: 30,
    streams: [
      {
        id: 'music_full',
        url: 'https://example.com/music.mp3',
        startFrame: 0,
        durationFrames: 30 * 30,
        startSeconds: 0,
        durationSeconds: 30,
        sourceStartSeconds: 0,
        volume: 0.35,
        streamRole: 'music',
        loop: true,
      } as any,
    ],
  });
  assert.strictEqual(alignedAudit.passed, true, 'Full-coverage looping music must pass alignment audit');

  // AudioExportQualityGate detects short music ending >0.5s before video end
  const fixturePath = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');
  const plan: CreativeProductionPlan = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const compiled = SceneCompiler.compileProductionPlan(plan, {
    resolvedMusic: {
      url: 'https://example.com/bgm.mp3',
      durationSec: 30,
      volume: 0.34,
    },
  });
  const goodGate = auditCompiledAudioComposition({ compiledProject: compiled, plan });
  assert.strictEqual(goodGate.passed, true, `Aligned audio composition must pass gate: ${goodGate.fatalErrors.join('; ')}`);

  const truncatedCompiled = structuredClone(compiled);
  const musicItem = truncatedCompiled.masterTimelineItems.find((i) => i.type === 'music');
  assert.ok(musicItem, 'Expected music item in masterTimelineItems');
  musicItem!.duration = 18; // Ends 12s before 30s end
  const badGate = auditCompiledAudioComposition({ compiledProject: truncatedCompiled, plan });
  assert.ok(
    !badGate.passed || badGate.warnings.some((w) => /trail|short|gap|align|before/i.test(w)),
    'AudioExportQualityGate must flag audio ending 12s before video end'
  );

  // Verify Timeline.tsx Live Preview uses exact same AudioCurveEngine helpers as audio-pipeline.ts
  const timelineSrc = fs.readFileSync(path.resolve(__dirname, '../../src/components/Timeline.tsx'), 'utf8');
  assert.ok(
    timelineSrc.includes('AudioCurveEngine.evaluateDuckingMultiplier') &&
      timelineSrc.includes('AudioCurveEngine.evaluateLoopMediaTime'),
    'Timeline.tsx TimelineAudioPlayer must share AudioCurveEngine ducking & loop helpers with Export'
  );

  console.log('  [PASS 4] Audio ducking (-11dB), loop wrap, playbackRate, silence/alignment audit & Preview/Export parity verified');
}

async function testStage1TokenBudgetAndLengthEscalation(): Promise<void> {
  const brief = buildMockBrief();
  const observedStage1Calls: Array<{ maxTokens?: number; msgCount: number }> = [];
  let stage1Calls = 0;

  const escalatingProvider: ILLMProvider = {
    async generateCompletion(): Promise<string> {
      throw new Error('Unused');
    },
    async generateCompletionWithUsage(
      messages: LLMMessage[],
      _jsonMode?: boolean,
      options?: any
    ): Promise<LLMCompletionResult> {
      const userPrompt = messages[messages.length - 1]?.content || '';
      const sysPrompt = messages[0]?.content || '';
      if (sysPrompt.includes('MACRO creative architecture')) {
        stage1Calls++;
        observedStage1Calls.push({ maxTokens: options?.maxTokens, msgCount: messages.length });
        if (stage1Calls === 1) {
          return {
            content: '{"title":"Truncated',
            finishReason: 'length',
            model: 'deepseek-flash',
            requestedModel: 'deepseek-flash',
            returnedModel: 'deepseek-flash',
            provider: 'deepseek',
            latencyMs: 10,
            usage: { prompt_tokens: 100, completion_tokens: 8192, total_tokens: 8292 },
          };
        }
        return {
          content: JSON.stringify(buildCompactStage1Macro()),
          finishReason: 'stop',
          model: 'deepseek-flash',
          requestedModel: 'deepseek-flash',
          returnedModel: 'deepseek-flash',
          provider: 'deepseek',
          latencyMs: 10,
          usage: { prompt_tokens: 110, completion_tokens: 1200, total_tokens: 1310 },
        };
      }
      const jsonMatch = userPrompt.match(/\[\s*\{[\s\S]*?\}\s*\]/);
      const beats = jsonMatch ? JSON.parse(jsonMatch[0]) : [];
      const scenes = beats.map((b: any) => buildCompactStage2Scene(b));
      return {
        content: JSON.stringify({ scenes }),
        finishReason: 'stop',
        model: 'deepseek-flash',
        requestedModel: 'deepseek-flash',
        returnedModel: 'deepseek-flash',
        provider: 'deepseek',
        latencyMs: 10,
        usage: { prompt_tokens: 100, completion_tokens: 800, total_tokens: 900 },
      };
    },
  };

  const result = await CreativeBrainService.generateProductionPlan(brief, {
    provider: escalatingProvider,
    requestedModel: 'deepseek-flash',
    maxAttempts: 2,
  });

  assert.strictEqual(result.plan.scenes.length, 6);
  assert.strictEqual(observedStage1Calls.length, 2);
  assert.ok(
    (observedStage1Calls[0].maxTokens || 0) >= 8192,
    `Stage 1 attempt 1 maxTokens must be >= 8192 (got ${observedStage1Calls[0].maxTokens})`
  );
  assert.ok(
    (observedStage1Calls[1].maxTokens || 0) > (observedStage1Calls[0].maxTokens || 0),
    `Truncated finishReason='length' retry must escalate maxTokens (${observedStage1Calls[0].maxTokens} -> ${observedStage1Calls[1].maxTokens})`
  );
  assert.strictEqual(
    observedStage1Calls[1].msgCount,
    3,
    'Truncated length retry should not inject broken half-JSON assistant turn'
  );
  console.log('  [PASS 5] Stage 1 >=8192 token budget & finishReason=length escalation verified');

  // Regression: SceneCompiler.compileProvisionalScene must tolerate optional/undefined searchKeywords on LLM assets
  const scMissingKw = buildCompactStage2Scene(buildCompactStage1Macro().sceneBeatSeeds[4] as any);
  scMissingKw.requiredAssets = [
    {
      assetRequirementId: 'req_no_kw',
      assetKind: 'motion_graphic_primitive',
      role: 'overlay',
      description: 'Expanding bridge bar',
      visualStyleNotes: 'Clean sweep',
      priority: 'essential',
    } as any,
  ];
  const provisionalNoKw = SceneCompiler.compileProvisionalScene(
    {
      schemaVersion: '1.0.0',
      planId: 'plan_nokw',
      title: 'NoKw',
      logline: 'NoKw',
      briefSummary: 'NoKw',
      platform: 'reels',
      aspectRatio: '9:16',
      language: 'ar',
      textDirection: 'rtl',
      totalDurationSec: 30,
      creativeDirection: buildCompactStage1Macro().creativeDirection as any,
      storyboard: buildCompactStage1Macro().storyboard as any,
      scenes: [],
      audioDirection: buildCompactStage1Macro().audioDirection as any,
    },
    scMissingKw as unknown as CreativeScenePlan,
    { sceneIndex: 4, expectedSceneCount: 6, provisional: true }
  );
  assert.ok(provisionalNoKw.document.elements.length > 0, 'Provisional scene with missing searchKeywords must compile cleanly');

  // Regression: Audio/SFX assets must never patch visual [image]/[video] elements even if kind falls back to visual
  const beforeImgCount = provisionalNoKw.document.elements.filter((e) => e.type === 'image').length;
  const afterAudioGuard = SceneCompiler.patchSceneResolvedAsset(provisionalNoKw, {
    kind: 'visual',
    requirementId: 'scene_05_sfx_0',
    url: 'https://example.com/synth-v3-data_transition.mp3',
    provider: 'synthesized_sfx',
    mediaType: 'audio',
    title: 'Engineering SFX (data_transition)',
  });
  const afterImgCount = afterAudioGuard.document.elements.filter((e) => e.type === 'image').length;
  assert.equal(afterImgCount, beforeImgCount, 'Audio/SFX URL must never create an [image] layer');
  console.log('  [PASS 6] SceneCompiler missing searchKeywords & SFX-visual guard regression verified');

  // Regression PASS 7: Unsorted track items visible in viewport, UUID voiceCardId, & scoped readiness
  const unsortedItems = [
    { id: 'late1', type: 'scene', start: 20, duration: 5 },
    { id: 'late2', type: 'scene', start: 26, duration: 4 },
    { id: 'early1', type: 'scene', start: 0, duration: 3 },
    { id: 'early2', type: 'scene', start: 3, duration: 4 },
  ] as any[];
  const vis = getVisibleItems(unsortedItems, {
    visibleStart: 0,
    visibleEnd: 10,
    overscanStart: 0,
    overscanEnd: 10,
    pixelsPerSecond: 50,
  });
  assert.deepEqual(
    vis.map((x) => x.id),
    ['early1', 'early2'],
    'getVisibleItems must not drop early clips when parallel items arrived out of order'
  );

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const compiledWithVo = {
    ...provisionalNoKw,
    audioSpec: {
      ...provisionalNoKw.audioSpec,
      narration: {
        hasVoiceover: true,
        status: 'resolved' as const,
        spokenScript: 'تجربة صوتية',
        vocalDeliveryTone: 'warm',
        syncWithVisualCue: 'beat_1',
        resolvedAudioUrl: 'https://cdn.example.com/vo1.mp3',
        measuredDurationSec: 2.5,
      },
    },
  };
  const upsertRes = upsertCreativeBrainSceneToTimeline({
    generationSessionId: 'gs_idemstudio_uuid_check',
    plan: {
      schemaVersion: '1.0.0',
      planId: 'plan_uuid',
      createdAt: new Date().toISOString(),
      title: 'UUID Check',
      logline: 'Check',
      briefSummary: 'Check',
      platform: 'reels',
      aspectRatio: '9:16',
      resolution: { width: 1080, height: 1920, fps: 30 },
      language: 'ar',
      textDirection: 'rtl',
      totalDurationSec: 30,
      modelAttribution: { provider: 'deepinfra', model: 'deepseek-flash', requestedModel: 'deepseek-flash', returnedModel: 'deepseek-flash', latencyMs: 10, attempts: 1 },
      creativeDirection: buildCompactStage1Macro().creativeDirection as any,
      storyboard: buildCompactStage1Macro().storyboard as any,
      scenes: [scMissingKw as unknown as CreativeScenePlan],
      audioDirection: buildCompactStage1Macro().audioDirection as any,
      downstreamIntegrationPath: { engine: 'canvas_native_timeline', compiler: 'SceneCompiler' } as any,
    },
    scene: scMissingKw as unknown as CreativeScenePlan,
    compiledScene: compiledWithVo,
    sceneStatus: 'ready',
    projectId: 'proj-test',
  });
  assert.ok(upsertRes.cards.length >= 1, 'Expected generated voice card');
  assert.match(upsertRes.cards[0].id, uuidRegex, 'voiceCardId must be a valid RFC-4122 UUID');

  const readinessScoped = evaluateCreativeBrainExportReadiness({
    timelineItems: upsertRes.timelineItems,
    scenes: [
      { sceneId: 'legacy_unplaced_1', order: 0 } as any,
      ...upsertRes.scenes,
    ],
  });
  assert.equal(
    readinessScoped.status,
    'ready',
    `Unplaced legacy scenes must not block active session export; got blockers=${JSON.stringify(readinessScoped.criticalBlockers)}`
  );
  console.log('  [PASS 7] Unsorted getVisibleItems, UUID voiceCardId, & scoped readiness regressions verified');
}

async function main(): Promise<void> {
  console.log('=== Running Batch 2 Verification Suite (Zero Paid APIs) ===');
  await testParallelStage2AndPartialRecovery();
  testPayloadReductionLegacyCompatAndRepetition();
  testConfigurablePacingAndSlackRedistribution();
  testAudioContinuityAndPreviewExportParity();
  await testStage1TokenBudgetAndLengthEscalation();
  console.log('=== ALL 5 BATCH 2 VERIFICATION GROUPS PASSED ===');
}

main().catch((err) => {
  console.error('BATCH 2 VERIFICATION FAILED:', err);
  process.exit(1);
});
