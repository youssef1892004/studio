/**
 * Muejam Studio — Controlled Offline Model Replay Benchmark (`deepseek-flash` vs `deepseek-v4-pro`)
 *
 * MANDATORY DISCLAIMER:
 * This is an OFFLINE REPLAY / RECORDED-OUTPUT BENCHMARK using deterministic mocked provider
 * responses and real repository evaluators (`validateCreativeProductionPlan`,
 * `validateStage2ExecutableScene`, `detectLeakedMetadataCopy`, `normalizeCreativeBrainPlan`,
 * and `calculateDeepSeekCost`).
 *
 * It proves evaluator/harness accuracy, schema validation, payload/token/cost math, and
 * sequential-vs-parallel latency modeling ONLY. It does NOT measure live LLM quality.
 * Live model comparison requires explicit user authorization before making paid API calls.
 */

import assert from 'node:assert';
import {
  CreativeBriefInput,
  CreativeProductionPlan,
  CreativeScenePlan,
} from '@/lib/creative-brain/types';
import {
  validateCreativeProductionPlan,
  validateStage2ExecutableScene,
} from '@/lib/creative-brain/validator';
import { detectLeakedMetadataCopy } from '@/lib/creative-brain/compiler/copy-sanitizer';
import { normalizeCreativeBrainPlan } from '@/lib/creative-plan-contract';
import { CreativeBrainService } from '@/server/ai/creative-brain/CreativeBrainService';
import { calculateDeepSeekCost, DEEPSEEK_RATES } from '@/server/ai/usage';
import type { ILLMProvider, LLMCompletionOptions, LLMCompletionResult, LLMMessage } from '@/server/providers/llm/ILLMProvider';

export interface BenchmarkBriefSpec {
  id: string;
  label: string;
  input: CreativeBriefInput;
  expectedBrandToken: string;
  expectedHexAnchors: string[];
}

export interface BenchmarkModelProfile {
  modelId: 'deepseek-flash' | 'deepseek-v4-pro';
  label: string;
  reasoningRatioOfCompletion: number; // e.g. 0.0 for flash, 0.50 for v4-pro
  verboseProseMultiplier: number;     // 1.0 = compact Batch 2 schema, 1.85 = verbose pre-Batch-2 schema
  simulatedStage1Ms: number;
  simulatedStage2BatchMs: number;
  cacheHitRatioStage2: number;
}

export interface BenchmarkCriteriaScore {
  briefId: string;
  modelId: string;
  narrativeQualityScore: number;      // 0..100
  sceneInstructionScore: number;      // 0..100
  schemaValid: boolean;
  strictExecutableValid: boolean;
  contractValid: boolean;
  brandConsistencyScore: number;      // 0..100
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  bytesPerScene: number;
  summedProviderLatencyMs: number;
  parallelWallClockMs: number;
  estimatedCostUsd: number;
}

const BENCHMARK_BRIEFS: BenchmarkBriefSpec[] = [
  {
    id: 'saas_16_9',
    label: 'Software SaaS Ad (16:9, EN, 35s)',
    expectedBrandToken: 'CloudPulse',
    expectedHexAnchors: ['#0EA5E9', '#10B981'],
    input: {
      brief:
        'Launch video for CloudPulse: instant GPU cluster observability with live latency heatmaps, one-click anomaly drilldowns, and zero-downtime autoscaling for engineering teams.',
      targetAudience: 'Platform Engineers and SaaS CTOs',
      videoPurpose: 'saas_demo',
      language: 'en',
      durationSec: 35,
      platform: 'youtube',
      aspectRatio: '16:9',
      brandIdentity: {
        brandName: 'CloudPulse',
        tagline: 'See every millisecond.',
        toneOfVoice: 'Crisp, technical, confident',
        primaryColor: '#0EA5E9',
        accentColor: '#10B981',
      },
      availableAssets: [
        {
          id: 'asset_cp_dash',
          name: 'cloudpulse-live-dashboard.png',
          mediaType: 'image',
          role: 'ui_screenshot',
          description: 'Live latency heatmap dashboard UI screenshot',
        },
      ],
    },
  },
  {
    id: 'arabic_creator_9_16',
    label: 'Arabic Creator Ad (9:16, AR RTL, 24s)',
    expectedBrandToken: 'معجم ستوديو',
    expectedHexAnchors: ['#F59E0B', '#10B981'],
    input: {
      brief:
        'إعلان سريع لصناع المحتوى العرب يقدم معجم ستوديو: حول فكرتك النصية إلى فيديو إبداعي متكامل بحركة سينمائية وتعليق صوتي عربي طبيعي خلال دقائق.',
      targetAudience: 'صناع المحتوى والمسوقون في العالم العربي',
      videoPurpose: 'creator_promo',
      language: 'ar',
      durationSec: 24,
      platform: 'instagram_reels',
      aspectRatio: '9:16',
      brandIdentity: {
        brandName: 'معجم ستوديو',
        tagline: 'فكرتك بإخراج سينمائي',
        toneOfVoice: 'ملهم، عصري، واضح',
        primaryColor: '#F59E0B',
        accentColor: '#10B981',
      },
    },
  },
  {
    id: 'brand_story_9_16',
    label: 'Pure Brand Story (9:16, EN, 30s)',
    expectedBrandToken: 'Muejam',
    expectedHexAnchors: ['#7C5CFF', '#F59E0B'],
    input: {
      brief:
        'A vertical brand film showing how creators break free from fragmented editing timelines and discover effortless AI-directed storytelling with Muejam.',
      targetAudience: 'Independent filmmakers and modern creative teams',
      videoPurpose: 'brand_story',
      language: 'en',
      durationSec: 30,
      platform: 'reels',
      aspectRatio: '9:16',
      brandIdentity: {
        brandName: 'Muejam',
        tagline: 'Direct your vision.',
        toneOfVoice: 'Cinematic, human, empowering',
        primaryColor: '#7C5CFF',
        accentColor: '#F59E0B',
      },
    },
  },
];

const MODEL_PROFILES: BenchmarkModelProfile[] = [
  {
    modelId: 'deepseek-flash',
    label: 'DeepSeek Flash (Compact Replay)',
    reasoningRatioOfCompletion: 0.0,
    verboseProseMultiplier: 1.0,
    simulatedStage1Ms: 7200,
    simulatedStage2BatchMs: 11800,
    cacheHitRatioStage2: 0.62,
  },
  {
    modelId: 'deepseek-v4-pro',
    label: 'DeepSeek V4 Pro (Reasoning Replay)',
    reasoningRatioOfCompletion: 0.51,
    verboseProseMultiplier: 1.75,
    simulatedStage1Ms: 48500,
    simulatedStage2BatchMs: 93500,
    cacheHitRatioStage2: 0.48,
  },
];

function buildRecordedMacroJson(spec: BenchmarkBriefSpec): Record<string, any> {
  const isAr = spec.input.language === 'ar';
  const brand = spec.expectedBrandToken;
  const primary = spec.expectedHexAnchors[0];
  const accent = spec.expectedHexAnchors[1];

  const rawDurations =
    spec.input.durationSec === 24
      ? [3.2, 5.4, 6.2, 5.8, 3.4]
      : spec.input.durationSec === 35
        ? [4.2, 6.8, 8.2, 7.6, 4.4, 3.8]
        : [3.6, 5.4, 4.8, 6.6, 6.0, 3.6];

  const roles =
    rawDurations.length === 5
      ? ['hook', 'problem', 'demo', 'proof', 'cta']
      : ['hook', 'problem', 'pivot', 'demo', 'proof', 'cta'];

  const intensities =
    rawDurations.length === 5 ? [8, 6, 7, 9, 8] : [8, 7, 4, 7, 9, 8];

  const anchors = ['center', 'left', 'center', 'right', 'left', 'center'];
  const compRoles = [
    'kinetic_statement',
    'split_editorial',
    'hero_plate',
    'product_showcase',
    'data_story',
    'brand_reveal',
  ];

  const beats = rawDurations.map((dur, idx) => ({
    sceneNumber: idx + 1,
    title: isAr ? `المشهد ${idx + 1}: ${brand}` : `${brand} Chapter ${idx + 1}`,
    narrativeRole: roles[idx],
    objective: isAr ? `توضيح قيمة ${brand} في مرحلة ${roles[idx]}` : `Advance ${roles[idx]} arc for ${brand}`,
    durationSec: dur,
    durationRationale: `Allocated ${dur}s for ${roles[idx]} energy ${intensities[idx]}/10`,
    intensityLevel: intensities[idx],
    compositionRole: compRoles[idx % compRoles.length],
    focalAnchor: anchors[idx % anchors.length],
    shotContinuity: idx === 0 ? 'new_visual' : 'transition',
    incomingBridge: idx === 0 ? 'Immediate frame-0 kinetic hook' : `Carry focal energy from scene ${idx}`,
    outgoingBridge: idx === rawDurations.length - 1 ? 'Clean brand lockup hold' : `Bridge into scene ${idx + 2}`,
    visualSeed: isAr
      ? `تكوين بصري مميز للمشهد ${idx + 1} يبرز ${brand}`
      : `Distinct visual environment ${idx + 1} showcasing ${brand} ${roles[idx]}`,
    paletteMood: {
      backgroundMood: idx < 2 ? 'deep_contrast' : 'luminous_clarity',
      primaryHex: primary,
      accentHex: accent,
      contrastMode: 'dark',
    },
    copyIntent: {
      headlineRole: roles[idx],
      keyMessage: isAr ? `${brand} يصنع الفارق` : `${brand} transforms the workflow`,
    },
  }));

  return {
    title: isAr ? `${brand} — الإخراج الذكي` : `${brand} — Story in Motion`,
    logline: isAr
      ? `رحلة بصرية متماسكة تكشف كيف يحول ${brand} الأفكار إلى فيديو احترافي.`
      : `A cohesive visual journey showing how ${brand} turns raw intent into cinema.`,
    briefSummary: spec.input.brief,
    language: spec.input.language === 'ar' ? 'ar' : 'en',
    textDirection: isAr ? 'rtl' : 'ltr',
    platform: spec.input.platform,
    totalDurationSec: spec.input.durationSec,
    creativeDirection: {
      artisticDirection: `Bespoke ${brand} visual storytelling with clear focal continuity`,
      visualStorytellingApproach: 'Coordinated focal handoffs and palette progression across acts',
      cinematicLanguage: 'Crisp editorial framing, controlled dolly push, clean negative space',
      colorStrategy: {
        concept: `${brand} progressive palette arc`,
        palette: {
          primary,
          secondary: accent,
          accent,
          background: '#0A0D16',
          surface: '#141B2D',
          textPrimary: '#F8FAFC',
          textMuted: '#94A3B8',
        },
        contrastMode: 'dark',
        progressionAcrossScenes: `Shifts from tense shadow to vibrant ${primary}/${accent} clarity`,
      },
      editingRhythm: {
        pacingProfile: 'Dynamic narrative pulse',
        averageCutCadenceSec: 4.8,
        energyCurve: beats.map((b) => ({
          phase: b.narrativeRole,
          energyLevel: b.intensityLevel,
          description: b.durationRationale,
        })),
        rhythmNotes: 'Tight opening hook, expanded demo/proof, crisp closing brand lockup',
      },
      overallCreativeConcept: `${brand} elevates creators from friction to effortless direction`,
      creativeThesisRationale: 'Show contrast, prove capability, land memorable brand lockup',
    },
    audioDirection: {
      overallAudioPhilosophy: 'Rhythmic score synchronized to visual cuts with sidechain ducking',
      voiceoverStrategy: {
        required: isAr,
        narratorPersona: isAr ? 'معلق عربي واثق ودافئ' : 'n/a',
        deliveryArc: isAr ? 'بداية مشوقة ثم ثقة وإلهام' : 'n/a',
        languageAndDialect: isAr ? 'Contemporary Modern Standard Arabic' : 'English',
        pacingGuidelines: 'Concise narration aligned to scene beats',
      },
      musicDirection: {
        genreAndStyle: 'Modern cinematic electronic-orchestral',
        emotionalArc: 'Tension -> clarity -> triumph',
        tempoBpmRange: '112-124 BPM',
        instrumentationPalette: ['warm synth bass', 'percussion', 'piano'],
        duckingStrategy: 'Duck music -11 dB under voiceover',
        musicPromptForSourcing: 'Modern cinematic electronic orchestral underscore 118 BPM no vocals',
      },
      soundDesignDirection: {
        sonicSignature: 'Clean tonal whooshes and crisp UI ticks',
        transitionAudioGrammar: 'Subtle risers across act shifts',
        spatialLayeringNotes: 'Balanced stereo bed with centered narration',
      },
      synchronizationPlan: {
        masterTimingDiscipline: 'Lock cuts to beat transitions',
        keySyncPoints: [{ timeSec: 0, visualEvent: 'Opening hook', audioEvent: 'Initial hit', creativeEffect: 'Immediate attention' }],
      },
    },
    storyboard: {
      sceneCount: beats.length,
      sceneCountRationale: `${beats.length} non-uniform beats tailored to ${spec.input.durationSec}s ${spec.input.platform}`,
      narrativeArc: 'Hook -> Friction -> Proof -> Brand Resolution',
      pacingBreakdown: 'Fast hook, breathing demo/proof, tight CTA',
      progressionBeats: beats.map((b) => ({
        sceneIndex: b.sceneNumber,
        beatName: b.title,
        emotionalShift: `Intensity ${b.intensityLevel}/10`,
        cognitiveGoal: b.objective,
      })),
    },
    sceneBeatSeeds: beats,
  };
}

function buildRecordedSceneBatch(
  spec: BenchmarkBriefSpec,
  profile: BenchmarkModelProfile,
  beatBatch: Array<any>,
  totalScenes: number
): { scenes: CreativeScenePlan[] } {
  const isAr = spec.input.language === 'ar';
  const brand = spec.expectedBrandToken;
  const primary = spec.expectedHexAnchors[0];
  const accent = spec.expectedHexAnchors[1];
  const extraPad =
    profile.verboseProseMultiplier > 1.2
      ? ' Detailed cinematic lighting contrast with layered depth cues, optical bokeh falloff, and editorial composition framing.'
      : '';

  const layouts = [
    'centered_hero',
    'split_editorial',
    'kinetic_type',
    'product_showcase',
    'layered_glass_cards',
    'brand_lockup',
  ] as const;
  const modes = [
    'ai_art_plate_with_typography',
    'editorial_ui_showcase',
    'stock_footage_broll',
    'editorial_ui_showcase',
    'data_story_cards',
    'brand_lockup_reveal',
  ] as const;
  const bgShifts = ['#0B0F1A', '#130D1C', '#0A1622', '#0D1B2A', '#111827', '#0F1020'];

  const scenes: CreativeScenePlan[] = beatBatch.map((beat) => {
    const idx = Math.max(0, Number(beat.sceneNumber) - 1);
    const isFinal = beat.sceneNumber === totalScenes;
    const headline = isFinal
      ? brand
      : isAr
        ? [`ابدأ قصتك مع ${brand}`, 'وداعاً لتشتت المونتاج', 'إخراج ذكي في لحظات', 'نتائج احترافية بسرعة', brand][idx % 5]
        : [`${brand} in Action`, 'Cut Through Workflow Noise', 'Real-Time Visual Precision', 'Verified Performance Scale', 'Built for Creators', brand][idx % 6];
    const supportingCopy = isAr
      ? `حركة متناسقة وجودة بث عالية (${beat.sceneNumber})`
      : `Clean editorial momentum for act ${beat.sceneNumber}`;

    return {
      sceneId: `scene_${String(beat.sceneNumber).padStart(2, '0')}`,
      sceneNumber: beat.sceneNumber,
      title: beat.title,
      narrativeRole: beat.narrativeRole,
      objective: beat.objective,
      durationSec: beat.durationSec,
      startTimeSec: beat.startTimeSec,
      endTimeSec: beat.endTimeSec,
      visualConcept: `${beat.visualSeed}.${extraPad}`,
      scenePalette: {
        background: bgShifts[idx % bgShifts.length],
        surface: '#162033',
        primary,
        secondary: accent,
        textPrimary: '#F8FAFC',
      },
      visualExecutionMode: isFinal ? 'brand_lockup_reveal' : modes[idx % modes.length],
      layoutArchetype: isFinal ? 'brand_lockup' : layouts[idx % layouts.length],
      typography: {
        headline,
        supportingCopy,
        highlightWords: [brand],
        hierarchy: isFinal ? 'brand_wordmark' : idx === 0 ? 'hero_headline' : 'editorial_lead',
        entryAnimation: isAr ? 'slide_in_right' : idx === 0 ? 'pop_in' : 'slide_in_up',
        placement: isFinal ? 'center' : idx % 2 === 0 ? 'top' : 'bottom_lower_third',
      },
      continuityBridge: {
        incomingBridge: beat.incomingBridge || 'Smooth visual handoff',
        outgoingBridge: beat.outgoingBridge || 'Carry focal line forward',
        focalAnchor: beat.focalAnchor || 'center',
        intensityLevel: beat.intensityLevel || 7,
        relationshipToPrevious: idx === 0 ? 'Opening hook' : `Continues act from scene ${idx}`,
        relationshipToNext: isFinal ? 'Final resolution' : `Leads into scene ${idx + 2}`,
      },
      artDirection: {
        environmentSetting: `Distinct scene ${beat.sceneNumber} editorial studio environment.${extraPad}`,
        lightingDesign: `Directional rim light in ${primary} with clean contrast.${extraPad}`,
        visualMetaphor: `Visual evolution stage ${beat.sceneNumber} for ${brand}.${extraPad}`,
        colorMoodShift: `Shifts accent balance toward ${idx % 2 === 0 ? primary : accent}`,
        compositionRole: isFinal ? 'brand_reveal' : idx === 3 ? 'product_showcase' : 'split_editorial',
        focalSubject: `${brand} focal visual ${beat.sceneNumber}`,
        negativeSpaceZone: idx % 2 === 0 ? 'bottom' : 'left',
        avoidMotifs: ['watermarks', 'baked-in text'],
      },
      layoutDecisions: {
        compositionApproach: `Asymmetric editorial framing #${beat.sceneNumber}.${extraPad}`,
        focalPoint: `Hero focal anchor (${beat.focalAnchor || 'center'})`,
        visualHierarchy: ['1st: headline', '2nd: hero visual'],
        spatialZones: [
          {
            zoneId: 'z1',
            role: 'hero_visual',
            boundsPercent: { x: 10, y: 14, width: 80, height: 52 },
            contentDescription: `Primary visual plate for scene ${beat.sceneNumber}.${extraPad}`,
            layerDepth: 'midground',
          },
          {
            zoneId: 'z2',
            role: 'typography_anchor',
            boundsPercent: { x: 10, y: 68, width: 80, height: 20 },
            contentDescription: `Headline & supporting copy zone.${extraPad}`,
            layerDepth: 'foreground',
          },
        ],
        negativeSpaceUsage: `Clean breathing room in ${idx % 2 === 0 ? 'bottom' : 'left'} zone`,
      },
      requiredAssets: [
        {
          assetRequirementId: `req_${beat.sceneNumber}_1`,
          assetKind: idx === 3 && spec.input.availableAssets?.length ? 'ui_screen' : 'still_image',
          role: 'hero_subject',
          description: `Hero visual for ${brand} scene ${beat.sceneNumber}`,
          visualStyleNotes: `Clean filmic lighting, zero text.${extraPad}`,
          searchKeywords: ['creative studio', 'modern workspace'],
          generationPrompt: `Cinematic uncluttered studio visual for scene ${beat.sceneNumber}, ${primary} rim light, zero text, zero logos`,
          matchedUserAssetId: idx === 3 ? spec.input.availableAssets?.[0]?.id : undefined,
          priority: 'essential',
          assetIntent: {
            coreSubjectAction: `Clean subject showcase for ${brand} beat ${beat.sceneNumber}`,
            synthesizableFx: ['volumetric_light_rays'],
            framingAngle: 'medium_editorial',
            optionalAesthetics: 'warm rim contrast',
          },
        },
      ],
      layeringAndDepth: {
        depthStrategy: `3-plane parallax stack.${extraPad}`,
        layers: [
          { zIndex: 1, layerName: 'Plate', layerRole: 'background', treatment: 'soft vignette', blendOrOpacityNote: '100%' },
          { zIndex: 2, layerName: 'Typography', layerRole: 'foreground', treatment: 'crisp contrast', blendOrOpacityNote: '100%' },
        ],
      },
      cameraMovement: {
        movementType: 'Smooth controlled dolly push',
        framing: 'Medium editorial frame',
        motionPathDescription: `Dolly push 1.0->1.08 over ${beat.durationSec}s`,
        speedCurve: 'easeInOutCubic',
        intensity: 'moderate',
        cameraStyle: 'dolly_push',
        perspectiveTiltDeg: 1.5,
      },
      textAndTypography: {
        headline: {
          text: headline,
          placementNotes: isFinal ? 'centered' : 'safe margin anchor',
          hierarchyRank: 1,
          visualTreatment: 'high contrast display',
          emphasisWords: [brand],
        },
        subtext: { text: supportingCopy, placementNotes: 'below headline', hierarchyRank: 2 },
        calloutElements: [],
        typographyDirection: {
          fontPairingMood: isAr ? 'Cairo Editorial Bold' : 'Inter Modern Editorial',
          scaleContrast: '2.2:1',
          alignmentStrategy: isAr ? 'right' : 'left',
          kineticTextBehavior: 'smooth reveal',
        },
      },
      animationInstructions: {
        choreographyConcept: `Coordinated entrance & exit choreography for scene ${beat.sceneNumber}.${extraPad}`,
        initialVisualState: 'Frame-0 visible visual plate with clean lighting',
        mainSubjectMovement: 'Gentle parallax drift synced to camera',
        secondaryMotion: 'Subtle volumetric light sweep',
        finalVisualState: 'Clean handoff to outgoing transition',
        motionTiming: 'Fast ease-out entrance, smooth hold',
        easingStrategy: 'easeOutCubic / spring',
        audioSyncNotes: 'Hit aligned with cut',
        motionPrimitives: [
          {
            primitive: isFinal ? 'logo_reveal_stage' : 'volumetric_light_rays',
            layerDepth: 'background',
            intensity: 0.45, // Strictly normalized [0.1..1.0]
            direction: 'radial',
            description: 'Subtle atmospheric depth',
          },
        ],
        timingBeats: [
          { offsetSec: 0.1, durationSec: 0.6, target: 'headline', action: 'reveal', easingFeel: 'easeOutCubic' },
        ],
        continuousMotionNotes: 'Continuous subtle camera drift',
      },
      transitionToNext: {
        type: isFinal ? 'Hold fade' : 'Cross dissolve',
        durationSec: 0.4,
        visualBridgeDescription: beat.outgoingBridge || 'Smooth dissolve bridge',
        motivatedBy: 'Narrative flow',
      },
      audioInstructions: {
        narration: {
          hasVoiceover: isAr,
          spokenScript: isAr ? `${headline}. ${supportingCopy}` : '',
          vocalDeliveryTone: isAr ? 'واثق وواضح' : '',
          pacingWpmTarget: isAr ? 115 : 0,
          pauseCues: [],
          syncWithVisualCue: isAr ? 'تزامن مع ظهور العنوان' : '',
        },
        musicCue: {
          roleInScene: beat.narrativeRole,
          energyLevel: beat.intensityLevel || 7,
          instrumentationFocus: 'Hybrid synth & piano',
          dynamicChange: 'Smooth swell',
        },
        soundEffects: [
          {
            cueTimeOffsetSec: 0.15,
            sfxDescription: 'Subtle cinematic whoosh',
            sonicPurpose: 'Accent cut transition',
            intensity: 'subtle',
            searchKeywords: ['soft whoosh'],
          },
        ],
        audioTransitionNote: 'Bridge music cleanly across cut',
      },
      creativeRationale: `Serves ${beat.narrativeRole} beat for ${brand}.${extraPad}`,
    };
  });

  return { scenes };
}

function createReplayProvider(
  spec: BenchmarkBriefSpec,
  profile: BenchmarkModelProfile
): ILLMProvider {
  let totalScenesCount = spec.input.durationSec === 24 ? 5 : 6;
  return {
    async generateCompletion(): Promise<string> {
      throw new Error('Unexpected generateCompletion without usage');
    },
    async generateCompletionWithUsage(
      messages: LLMMessage[],
      _jsonMode?: boolean,
      options?: LLMCompletionOptions
    ): Promise<LLMCompletionResult> {
      const promptChars = messages.reduce((sum, m) => sum + (m.content?.length || 0), 0);
      const promptTokens = Math.max(400, Math.round(promptChars / 4));
      const userMsg = messages[messages.length - 1]?.content || '';
      const isStage2 = userMsg.includes('GENERATE SCENE SPECS FOR THESE EXACT BEATS');

      let contentObj: any;
      let latencyMs: number;
      let cacheHitTokens = 0;

      if (!isStage2) {
        contentObj = buildRecordedMacroJson(spec);
        totalScenesCount = contentObj.sceneBeatSeeds.length;
        latencyMs = profile.simulatedStage1Ms;
      } else {
        const jsonMatch = userMsg.match(/\[\s*\{[\s\S]*?\}\s*\]/);
        const beatBatch = jsonMatch ? JSON.parse(jsonMatch[0]) : [];
        contentObj = buildRecordedSceneBatch(spec, profile, beatBatch, totalScenesCount);
        latencyMs = profile.simulatedStage2BatchMs;
        cacheHitTokens = Math.round(promptTokens * profile.cacheHitRatioStage2);
      }

      const content = JSON.stringify(contentObj);
      const visibleCompletionTokens = Math.max(200, Math.round(content.length / 3.6));
      const reasoningTokens =
        profile.reasoningRatioOfCompletion > 0
          ? Math.round(
              (visibleCompletionTokens * profile.reasoningRatioOfCompletion) /
                (1 - profile.reasoningRatioOfCompletion)
            )
          : 0;
      const completionTokens = visibleCompletionTokens + reasoningTokens;

      return {
        content,
        model: options?.model || profile.modelId,
        requestedModel: options?.model || profile.modelId,
        returnedModel: options?.model || profile.modelId,
        provider: 'deepseek',
        latencyMs,
        finishReason: 'stop',
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: promptTokens + completionTokens,
          prompt_cache_hit_tokens: cacheHitTokens,
          prompt_cache_miss_tokens: Math.max(0, promptTokens - cacheHitTokens),
          completion_tokens_details: {
            reasoning_tokens: reasoningTokens,
          },
        } as any,
      };
    },
  };
}

export function evaluatePlanAgainstCriteria(
  plan: CreativeProductionPlan,
  spec: BenchmarkBriefSpec,
  telemetry: {
    promptTokens: number;
    completionTokens: number;
    reasoningTokens: number;
    promptCacheHitTokens: number;
    promptCacheMissTokens: number;
    totalTokens: number;
    latencyMs: number;
  },
  profile: BenchmarkModelProfile
): BenchmarkCriteriaScore {
  // 1. Narrative Quality (0..100): continuity bridges, intensity variation, non-uniform pacing, unique headlines
  const scenes = plan.scenes || [];
  const bridgeCount = scenes.filter(
    (s) => Boolean(s.continuityBridge?.incomingBridge || s.transitionToNext?.visualBridgeDescription)
  ).length;
  const durations = scenes.map((s) => s.durationSec);
  const meanDur = durations.reduce((a, b) => a + b, 0) / Math.max(1, durations.length);
  const durVariance =
    durations.reduce((acc, d) => acc + Math.pow(d - meanDur, 2), 0) / Math.max(1, durations.length);
  const nonUniformBonus = durVariance > 0.25 ? 30 : 0;
  const intensities = scenes.map((s) => s.continuityBridge?.intensityLevel ?? s.audioInstructions?.musicCue?.energyLevel ?? 5);
  const intensitySpan = Math.max(...intensities) - Math.min(...intensities);
  const intensityBonus = intensitySpan >= 2 ? 25 : 10;
  const uniqueHeadlines = new Set(
    scenes.map((s) => (s.typography?.headline || s.textAndTypography?.headline?.text || '').trim().toLowerCase()).filter(Boolean)
  ).size;
  const headlineVarietyScore = Math.min(20, Math.round((uniqueHeadlines / Math.max(1, scenes.length)) * 20));
  const narrativeQualityScore = Math.min(
    100,
    Math.round((bridgeCount / Math.max(1, scenes.length)) * 25) + nonUniformBonus + intensityBonus + headlineVarietyScore
  );

  // 2. Scene Instruction Quality (0..100): strict executable art direction, normalized motionPrimitives, zero leaks, asset specificity
  const strictErrors: Array<{ path: string; message: string }> = [];
  let normalizedPrimsOk = 0;
  let totalPrims = 0;
  let leakCount = 0;
  let specificAssets = 0;

  scenes.forEach((sc, idx) => {
    validateStage2ExecutableScene(sc, idx, strictErrors, { strictExecutableArtDirection: true });
    for (const p of sc.animationInstructions?.motionPrimitives || []) {
      totalPrims++;
      if (typeof p.intensity === 'number' && p.intensity >= 0.05 && p.intensity <= 1.0) normalizedPrimsOk++;
    }
    const copyCandidates = [sc.typography?.headline, sc.typography?.supportingCopy].filter(Boolean) as string[];
    for (const c of copyCandidates) {
      if (detectLeakedMetadataCopy(c, { language: plan.language, direction: plan.textDirection }).leaked) {
        leakCount++;
      }
    }
    if ((sc.requiredAssets || []).some((r) => Boolean(r.generationPrompt || r.matchedUserAssetId || r.assetIntent?.coreSubjectAction))) {
      specificAssets++;
    }
  });

  const strictExecutableValid = strictErrors.length === 0;
  const sceneInstructionScore = Math.min(
    100,
    (strictExecutableValid ? 40 : Math.max(0, 40 - strictErrors.length * 8)) +
      (totalPrims > 0 ? Math.round((normalizedPrimsOk / totalPrims) * 20) : 15) +
      (leakCount === 0 ? 20 : Math.max(0, 20 - leakCount * 10)) +
      Math.round((specificAssets / Math.max(1, scenes.length)) * 20)
  );

  // 3. Schema & Contract Validity
  const planVal = validateCreativeProductionPlan(plan);
  const contractRes = normalizeCreativeBrainPlan(plan);

  // 4. Brand Consistency (0..100)
  const lastScene = scenes[scenes.length - 1];
  const lastHeadline = (lastScene?.typography?.headline || lastScene?.textAndTypography?.headline?.text || '').toLowerCase();
  const brandInFinal = lastHeadline.includes(spec.expectedBrandToken.toLowerCase()) ? 40 : 0;
  const paletteAlignedCount = scenes.filter((s) => {
    const p = s.scenePalette;
    return p && (p.primary.toLowerCase() === spec.expectedHexAnchors[0].toLowerCase() || p.secondary.toLowerCase() === spec.expectedHexAnchors[1].toLowerCase());
  }).length;
  const paletteScore = Math.round((paletteAlignedCount / Math.max(1, scenes.length)) * 40);
  const langExpected = spec.input.language === 'ar' ? 'rtl' : 'ltr';
  const dirScore = plan.textDirection === langExpected ? 20 : 0;
  const brandConsistencyScore = Math.min(100, brandInFinal + paletteScore + dirScore);

  // 5–7. Tokens, Bytes/Scene, Parallel Wall-Clock, Cost via real usage.ts
  const bytesPerScene = Math.round(Buffer.byteLength(JSON.stringify(scenes), 'utf8') / Math.max(1, scenes.length));
  const parallelWallClockMs = profile.simulatedStage1Ms + profile.simulatedStage2BatchMs;
  const cost = calculateDeepSeekCost({
    prompt_tokens: telemetry.promptTokens,
    completion_tokens: telemetry.completionTokens,
    total_tokens: telemetry.totalTokens,
    prompt_cache_hit_tokens: telemetry.promptCacheHitTokens,
    prompt_cache_miss_tokens: telemetry.promptCacheMissTokens,
  });

  return {
    briefId: spec.id,
    modelId: profile.modelId,
    narrativeQualityScore,
    sceneInstructionScore,
    schemaValid: planVal.valid,
    strictExecutableValid,
    contractValid: contractRes.validation.valid,
    brandConsistencyScore,
    promptTokens: telemetry.promptTokens,
    completionTokens: telemetry.completionTokens,
    reasoningTokens: telemetry.reasoningTokens,
    totalTokens: telemetry.totalTokens,
    bytesPerScene,
    summedProviderLatencyMs: telemetry.latencyMs,
    parallelWallClockMs,
    estimatedCostUsd: Number(cost.totalCost.toFixed(6)),
  };
}

async function runBenchmark(): Promise<void> {
  console.log('===============================================================================');
  console.log('Muejam Studio — Controlled Offline Model Replay Benchmark');
  console.log('DISCLAIMER: OFFLINE REPLAY / RECORDED-OUTPUT BENCHMARK ONLY (0 paid API calls).');
  console.log('Proves evaluator/harness accuracy, schema validation & cost math — NOT live LLM quality.');
  console.log('===============================================================================\n');

  const results: BenchmarkCriteriaScore[] = [];

  for (const brief of BENCHMARK_BRIEFS) {
    for (const profile of MODEL_PROFILES) {
      const provider = createReplayProvider(brief, profile);
      const gen = await CreativeBrainService.generateProductionPlan(brief.input, {
        provider,
        requestedModel: profile.modelId,
        maxAttempts: 1,
      });

      assert.ok(gen.telemetry, `Telemetry missing for ${brief.id} / ${profile.modelId}`);
      const score = evaluatePlanAgainstCriteria(gen.plan, brief, gen.telemetry!, profile);
      results.push(score);

      // Verify all scores are well-formed and valid
      assert.strictEqual(score.schemaValid, true, `Schema must validate for ${brief.id}/${profile.modelId}`);
      assert.strictEqual(score.strictExecutableValid, true, `Strict P1 art direction must validate for ${brief.id}/${profile.modelId}`);
      assert.strictEqual(score.contractValid, true, `CreativePlanContract must validate for ${brief.id}/${profile.modelId}`);
      assert.ok(score.narrativeQualityScore >= 80, `Narrative score too low (${score.narrativeQualityScore})`);
      assert.ok(score.sceneInstructionScore >= 90, `Scene instruction score too low (${score.sceneInstructionScore})`);
      assert.ok(score.brandConsistencyScore >= 90, `Brand consistency score too low (${score.brandConsistencyScore})`);

      // Cross-verify cost math matches DEEPSEEK_RATES exactly
      const expectedCost =
        gen.telemetry!.promptCacheHitTokens * DEEPSEEK_RATES.CACHE_HIT_INPUT +
        gen.telemetry!.promptCacheMissTokens * DEEPSEEK_RATES.CACHE_MISS_INPUT +
        gen.telemetry!.completionTokens * DEEPSEEK_RATES.OUTPUT;
      assert.ok(
        Math.abs(score.estimatedCostUsd - expectedCost) < 1e-5,
        `Cost mismatch: got ${score.estimatedCostUsd}, expected ${expectedCost}`
      );
    }
  }

  // Discriminator check: verify evaluator penalizes uniform-slab + leaked-copy + unnormalized-intensity plans
  const degradedBrief = BENCHMARK_BRIEFS[0];
  const degradedGen = await CreativeBrainService.generateProductionPlan(degradedBrief.input, {
    provider: createReplayProvider(degradedBrief, MODEL_PROFILES[0]),
    requestedModel: 'deepseek-flash',
    maxAttempts: 1,
  });
  const mutated = structuredClone(degradedGen.plan);
  mutated.scenes.forEach((sc, i) => {
    sc.durationSec = 5.0;
    sc.startTimeSec = i * 5;
    sc.endTimeSec = (i + 1) * 5;
    sc.typography = { ...sc.typography!, headline: 'Beat 01', supportingCopy: 'Show effortless creation' };
    sc.animationInstructions.motionPrimitives = [
      { primitive: 'volumetric_light_rays', layerDepth: 'background', intensity: 8, direction: 'radial', description: 'unnormalized' },
    ];
  });
  const degradedScore = evaluatePlanAgainstCriteria(mutated, degradedBrief, degradedGen.telemetry!, MODEL_PROFILES[0]);
  const cleanScore = results.find((r) => r.briefId === degradedBrief.id && r.modelId === 'deepseek-flash')!;
  assert.ok(
    degradedScore.narrativeQualityScore < cleanScore.narrativeQualityScore - 20,
    'Evaluator must penalize uniform-slab/duplicate-headline plans'
  );
  assert.ok(
    degradedScore.sceneInstructionScore < cleanScore.sceneInstructionScore - 20,
    'Evaluator must penalize leaked metadata & unnormalized motionPrimitives.intensity'
  );

  // Print structured Markdown comparison table
  console.log('| Brief | Model (Replay) | Narrative | SceneInstr | Schema/Strict | Brand | Tokens (Reas) | B/Scene | Parallel ms | Est Cost |');
  console.log('|---|---|---:|---:|---|---:|---|---:|---:|---:|');
  for (const r of results) {
    console.log(
      `| ${r.briefId} | ${r.modelId} | ${r.narrativeQualityScore} | ${r.sceneInstructionScore} | ${r.schemaValid && r.strictExecutableValid ? 'PASS' : 'FAIL'} | ${r.brandConsistencyScore} | ${r.totalTokens} (${r.reasoningTokens}) | ${r.bytesPerScene} | ${r.parallelWallClockMs} | $${r.estimatedCostUsd.toFixed(5)} |`
    );
  }
  console.log('\n[PASS] Controlled offline replay benchmark & discriminator checks passed (0 paid API calls).');
}

runBenchmark().catch((err) => {
  console.error('MODEL BENCHMARK FAILED:', err);
  process.exit(1);
});
