import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeCroppedMediaDrawRect } from '@/lib/composition/media-crop';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import { validateCreativeProductionPlan } from '@/lib/creative-brain/validator';
import { materializeCreativeBrainToTimeline } from '@/lib/creative-brain/timeline-materializer';
import type { CreativeBriefInput, CreativeProductionPlan } from '@/lib/creative-brain/types';
import { visionResultToAssetAnalysis } from '@/lib/director/asset-intelligence-manager';
import { prepareAssetsForCreativeBrain } from '@/lib/creation-chat/chat-helpers';
import { CreativeBrainPromptBuilder } from '@/server/ai/creative-brain/CreativeBrainPromptBuilder';
import { CreativeBrainService } from '@/server/ai/creative-brain/CreativeBrainService';
import { TargetedSceneCorrector } from '@/server/ai/creative-brain/TargetedSceneCorrector';
import {
  buildDemoProductionDoctrine,
  computeAspectSafeZones,
  computeReadableTypeFloors,
} from '@/server/ai/prompts/demo-production-doctrine';
import {
  DeepInfraVisionProvider,
  evaluateVisionRubricDecision,
} from '@/server/providers/vision/DeepInfraVisionProvider';

const { launchOfflineLabBrowser } = require(
  path.resolve(__dirname, '../../scripts/video-lab/browser-launcher.js')
);
const { startLabServer } = require(
  path.resolve(__dirname, '../../scripts/video-lab/lab-server.js')
);
const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;

const ARTIFACT_OUT_DIR =
  process.env.VERTICAL_E2E_OUT_DIR || path.join(os.tmpdir(), 'muejam-vertical-e2e');

function runFfprobeJson(filePath: string): any {
  const stdout = execFileSync(
    ffprobePath,
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath],
    { encoding: 'utf8' }
  );
  return JSON.parse(stdout);
}

function extractFramePng(mp4Path: string, timestampSec: number, outPngPath: string): void {
  execFileSync(
    ffmpegPath,
    ['-y', '-ss', timestampSec.toFixed(3), '-i', mp4Path, '-frames:v', '1', outPngPath],
    { stdio: 'pipe' }
  );
}

function buildVoiceLedMockPlan(
  durationSec: number,
  segments: Array<{ startSec: number; endSec: number; text: string }>,
  screenshotUrl: string
): CreativeProductionPlan {
  return {
    schemaVersion: '1.0.0',
    planId: 'plan_vertical_e2e_test',
    createdAt: '2026-12-18T00:00:00.000Z',
    title: 'PulseFlow Live Telemetry Demo',
    logline: 'Voice-led vertical demo highlighting real cropped UI panels.',
    briefSummary: 'Show cropped UI panels synced to voiceover sentence cuts.',
    language: 'en',
    textDirection: 'ltr',
    platform: 'youtube',
    aspectRatio: '9:16',
    resolution: { width: 1080, height: 1920, fps: 30 },
    requestedDurationSec: durationSec,
    totalDurationSec: durationSec,
    voiceLed: true,
    brandIdentity: {
      brandName: 'PulseFlow',
      tagline: 'Zero blindspots in production.',
      primaryColor: '#0EA5E9',
      secondaryColor: '#0284C7',
      accentColor: '#10B981',
    },
    modelAttribution: {
      provider: 'deepseek',
      model: 'deepseek-v4-pro',
      requestedModel: 'deepseek-v4-pro',
      returnedModel: 'deepseek-v4-pro',
      latencyMs: 10,
      attempts: 1,
    },
    creativeDirection: {
      artisticDirection: 'High-clarity product showcase centered on real UI.',
      visualStorytellingApproach: 'Voice-led cropped screen inspection',
      cinematicLanguage: 'Crisp full-bleed product framing with smooth push-in',
      colorStrategy: {
        concept: 'Clean slate canvas with cyan/emerald telemetry contrast',
        palette: {
          primary: '#0EA5E9',
          secondary: '#0284C7',
          accent: '#10B981',
          background: '#08101E',
          surface: '#111C2F',
          textPrimary: '#F8FAFC',
          textMuted: '#94A3B8',
        },
        contrastMode: 'dark',
        progressionAcrossScenes: 'Full interface hero -> tight chart drilldown -> brand lockup',
      },
      editingRhythm: {
        pacingProfile: 'voice_led_natural',
        averageCutCadenceSec: 2.2,
        energyCurve: [
          { phase: 'hook', energyLevel: 7, description: 'Immediate product overview' },
          { phase: 'detail', energyLevel: 8, description: 'Tight metric focus' },
          { phase: 'cta', energyLevel: 6, description: 'Clean brand close' },
        ],
        rhythmNotes: 'Cut strictly at transcript segment boundaries.',
      },
      overallCreativeConcept: 'Put real readable product UI at full vertical height.',
      creativeThesisRationale: 'Phone viewers need zoomed UI panels rather than tiny shrunk fullscreens.',
    },
    storyboard: {
      sceneCount: 3,
      sceneCountRationale: 'Three natural spoken sentences.',
      narrativeArc: 'Overview -> Detail -> Brand Reveal',
      pacingBreakdown: 'Matches 3 uploaded narration sentences exactly.',
      progressionBeats: [
        { sceneIndex: 1, beatName: 'Overview', emotionalShift: 'curiosity', cognitiveGoal: 'Recognize dashboard' },
        { sceneIndex: 2, beatName: 'Detail', emotionalShift: 'confidence', cognitiveGoal: 'Read KPI card' },
        { sceneIndex: 3, beatName: 'Close', emotionalShift: 'action', cognitiveGoal: 'Remember PulseFlow' },
      ],
    },
    scenes: [
      {
        sceneId: 'scene_01',
        sceneNumber: 1,
        title: 'Live Command Overview',
        narrativeRole: 'hook',
        objective: 'Show hero product screen immediately.',
        durationSec: Number((segments[0].endSec - segments[0].startSec).toFixed(3)),
        shotContinuity: 'new_visual',
        intensityLevel: 7,
        startTimeSec: segments[0].startSec,
        endTimeSec: segments[0].endSec,
        visualConcept: 'Full-bleed zoomed UI header and KPI overview panel.',
        visualMode: 'screen_hero',
        screenshotPlan: {
          assetId: 'asset_dashboard_1',
          focusRegion: { x: 24, y: 6, width: 48, height: 42 },
          readableElement: '99.98% Uptime KPI Header',
        },
        cameraMove: {
          type: 'push_in',
          fromScale: 1.0,
          toScale: 1.08,
          motivatedBy: 'Draw eye into headline KPI metric',
        },
        layoutDecisions: {
          compositionApproach: 'full bleed product capture',
          focalPoint: '99.98% Uptime KPI',
          visualHierarchy: ['Uptime KPI', 'Headline'],
          spatialZones: [
            {
              zoneId: 'hero_ui',
              role: 'product_screen',
              boundsPercent: { x: 0, y: 0, width: 100, height: 100 },
              contentDescription: 'Uploaded PulseFlow UI capture',
              layerDepth: 'background',
            },
          ],
          negativeSpaceUsage: 'bottom lower third',
        },
        requiredAssets: [
          {
            assetRequirementId: 'req_screen_01',
            assetKind: 'ui_screen',
            role: 'hero_subject',
            description: 'PulseFlow telemetry UI capture',
            visualStyleNotes: 'crisp UI',
            searchKeywords: [],
            matchedUserAssetId: 'asset_dashboard_1',
            priority: 'essential',
          },
        ],
        layeringAndDepth: {
          depthStrategy: 'full bleed UI plane',
          layers: [{ zIndex: 1, layerName: 'hero_ui', layerRole: 'foreground', treatment: 'sharp crop' }],
        },
        cameraMovement: {
          movementType: 'slow dolly push',
          framing: 'tight UI crop',
          motionPathDescription: 'push in slowly',
          speedCurve: 'ease-in-out',
          intensity: 'subtle',
        },
        textAndTypography: {
          headline: {
            text: '99.98% Live Uptime',
            placementNotes: 'bottom lower third',
            hierarchyRank: 1,
            visualTreatment: 'bold contrast',
          },
          typographyDirection: {
            fontPairingMood: 'modern geometric',
            scaleContrast: 'high',
            alignmentStrategy: 'center',
            kineticTextBehavior: 'slide_in_up',
          },
        },
        typography: {
          headline: '99.98% Live Uptime',
          hierarchy: 'hero_headline',
          entryAnimation: 'slide_in_up',
          placement: 'bottom_lower_third',
        },
        animationInstructions: {
          choreographyConcept: 'Immediate UI legibility',
          timingBeats: [
            { offsetSec: 0, durationSec: 0.8, target: 'hero_ui', action: 'reveal', easingFeel: 'ease-out' },
          ],
          continuousMotionNotes: 'gentle zoom',
        },
        transitionToNext: {
          type: 'cross_dissolve',
          durationSec: 0.25,
          visualBridgeDescription: 'Move from KPI header to chart region',
          motivatedBy: 'Transition to latency chart',
        },
        audioInstructions: {
          narration: {
            hasVoiceover: true,
            spokenScript: segments[0].text,
            vocalDeliveryTone: 'clear',
            syncWithVisualCue: 'KPI header appears immediately',
          },
          musicCue: { roleInScene: 'bed', energyLevel: 5, instrumentationFocus: 'clean synth' },
          soundEffects: [],
          audioTransitionNote: 'smooth cut on sentence end',
        },
        creativeRationale: 'First sentence maps strictly to sentence 1 audio.',
      },
      {
        sceneId: 'scene_02',
        sceneNumber: 2,
        title: 'Latency Drilldown',
        narrativeRole: 'proof',
        objective: 'Tight crop onto bright emerald KPI & chart region.',
        durationSec: Number((segments[1].endSec - segments[1].startSec).toFixed(3)),
        shotContinuity: 'continuous',
        intensityLevel: 8,
        startTimeSec: segments[1].startSec,
        endTimeSec: segments[1].endSec,
        visualConcept: 'Tight zoomed detail of latency sparkline and 12ms badge.',
        visualMode: 'screen_detail',
        screenshotPlan: {
          assetId: 'asset_dashboard_1',
          focusRegion: { x: 52, y: 48, width: 44, height: 46 },
          readableElement: '12ms Latency Chart Panel',
        },
        cameraMove: {
          type: 'pan_lr',
          fromScale: 1.04,
          toScale: 1.08,
          motivatedBy: 'Sweep across live chart trend',
        },
        layoutDecisions: {
          compositionApproach: 'tight UI panel magnification',
          focalPoint: '12ms P95 chart',
          visualHierarchy: ['12ms chart', 'Caption'],
          spatialZones: [
            {
              zoneId: 'detail_ui',
              role: 'product_screen_detail',
              boundsPercent: { x: 0, y: 0, width: 100, height: 100 },
              contentDescription: 'Tight crop of lower right KPI chart',
              layerDepth: 'background',
            },
          ],
          negativeSpaceUsage: 'bottom lower third',
        },
        requiredAssets: [
          {
            assetRequirementId: 'req_screen_02',
            assetKind: 'ui_screen',
            role: 'hero_subject',
            description: 'PulseFlow chart detail crop',
            visualStyleNotes: 'crisp UI',
            searchKeywords: [],
            matchedUserAssetId: 'asset_dashboard_1',
            priority: 'essential',
          },
        ],
        layeringAndDepth: {
          depthStrategy: 'full bleed crop',
          layers: [{ zIndex: 1, layerName: 'detail_ui', layerRole: 'foreground', treatment: 'sharp detail crop' }],
        },
        cameraMovement: {
          movementType: 'pan left to right',
          framing: 'tight chart detail',
          motionPathDescription: 'pan horizontally',
          speedCurve: 'ease-in-out',
          intensity: 'moderate',
        },
        textAndTypography: {
          headline: {
            text: '12ms Global P95',
            placementNotes: 'bottom lower third',
            hierarchyRank: 1,
            visualTreatment: 'clean contrast',
          },
          typographyDirection: {
            fontPairingMood: 'modern',
            scaleContrast: 'high',
            alignmentStrategy: 'center',
            kineticTextBehavior: 'slide_in_up',
          },
        },
        typography: {
          headline: '12ms Global P95',
          hierarchy: 'editorial_lead',
          entryAnimation: 'slide_in_up',
          placement: 'bottom_lower_third',
        },
        animationInstructions: {
          choreographyConcept: 'Smooth horizontal inspection across chart',
          timingBeats: [
            { offsetSec: 0, durationSec: 0.8, target: 'detail_ui', action: 'pan_in', easingFeel: 'ease-in-out' },
          ],
          continuousMotionNotes: 'continuous pan',
        },
        transitionToNext: {
          type: 'cross_dissolve',
          durationSec: 0.25,
          visualBridgeDescription: 'Resolve to PulseFlow brand close',
          motivatedBy: 'Final sentence brand CTA',
        },
        audioInstructions: {
          narration: {
            hasVoiceover: true,
            spokenScript: segments[1].text,
            vocalDeliveryTone: 'confident',
            syncWithVisualCue: 'Chart center fills phone screen',
          },
          musicCue: { roleInScene: 'bed', energyLevel: 6, instrumentationFocus: 'clean pulse' },
          soundEffects: [],
          audioTransitionNote: 'clean transition',
        },
        creativeRationale: 'Zooms deeply into multi-panel screenshot so chart labels stay readable on phone.',
      },
      {
        sceneId: 'scene_03',
        sceneNumber: 3,
        title: 'PulseFlow Brand Close',
        narrativeRole: 'cta',
        objective: 'Clear concise brand reveal CTA.',
        durationSec: Number((segments[2].endSec - segments[2].startSec).toFixed(3)),
        shotContinuity: 'transition',
        intensityLevel: 6,
        startTimeSec: segments[2].startSec,
        endTimeSec: segments[2].endSec,
        visualConcept: 'Brand wordmark lockup and concise trial CTA.',
        visualMode: 'brand_reveal',
        layoutDecisions: {
          compositionApproach: 'centered brand lockup',
          focalPoint: 'PulseFlow CTA',
          visualHierarchy: ['Brand Wordmark', 'CTA'],
          spatialZones: [
            {
              zoneId: 'brand_stage',
              role: 'brand_mark',
              boundsPercent: { x: 15, y: 20, width: 70, height: 60 },
              contentDescription: 'PulseFlow brand lockup and CTA',
              layerDepth: 'foreground',
            },
          ],
          negativeSpaceUsage: 'center',
        },
        artDirection: {
          environmentSetting: 'Warm cobalt architectural glow',
          lightingDesign: 'Crisp studio spotlight',
          visualMetaphor: 'Signal lockup',
          compositionRole: 'brand_reveal',
          focalSubject: 'PulseFlow wordmark',
          negativeSpaceZone: 'center',
        },
        requiredAssets: [
          {
            assetRequirementId: 'req_brand_badge_03',
            assetKind: 'motion_graphic_primitive',
            role: 'overlay',
            description: 'Brand lockup accent glow',
            visualStyleNotes: 'clean minimal lockup',
            searchKeywords: [],
            priority: 'optional',
          },
        ],
        layeringAndDepth: {
          depthStrategy: 'centered lockup',
          layers: [{ zIndex: 2, layerName: 'brand_stage', layerRole: 'foreground', treatment: 'centered wordmark' }],
        },
        cameraMovement: {
          movementType: 'slow pull out',
          framing: 'centered',
          motionPathDescription: 'gentle hold',
          speedCurve: 'ease-out',
          intensity: 'subtle',
        },
        textAndTypography: {
          headline: {
            text: 'PulseFlow Cloud',
            placementNotes: 'center',
            hierarchyRank: 1,
            visualTreatment: 'bold brand',
          },
          subtext: {
            text: 'Start free telemetry today',
            placementNotes: 'center',
            hierarchyRank: 2,
          },
          typographyDirection: {
            fontPairingMood: 'modern',
            scaleContrast: 'high',
            alignmentStrategy: 'center',
            kineticTextBehavior: 'scale_up',
          },
        },
        typography: {
          headline: 'PulseFlow Cloud',
          supportingCopy: 'Start free telemetry today',
          hierarchy: 'brand_wordmark',
          entryAnimation: 'scale_up',
          placement: 'center',
        },
        animationInstructions: {
          choreographyConcept: 'Confident brand signoff',
          timingBeats: [
            { offsetSec: 0, durationSec: 0.7, target: 'brand_stage', action: 'scale_up', easingFeel: 'ease-out' },
          ],
          continuousMotionNotes: 'clean hold',
        },
        transitionToNext: {
          type: 'hold_on_brand',
          durationSec: 0,
          visualBridgeDescription: 'Hold on brand lockup',
          motivatedBy: 'Ending CTA',
        },
        audioInstructions: {
          narration: {
            hasVoiceover: true,
            spokenScript: segments[2].text,
            vocalDeliveryTone: 'warm CTA',
            syncWithVisualCue: 'Wordmark settles on final beat',
          },
          musicCue: { roleInScene: 'outro', energyLevel: 5, instrumentationFocus: 'resolve chord' },
          soundEffects: [],
          audioTransitionNote: 'clean fade out',
        },
        creativeRationale: 'Brand signoff aligned with final narration sentence.',
      },
    ],
    audioDirection: {
      overallAudioPhilosophy: 'Voice-led master clock at 1.0x speed.',
      voiceoverStrategy: {
        required: true,
        narratorPersona: 'Founder voice',
        deliveryArc: 'direct to reassuring',
        languageAndDialect: 'English',
        pacingGuidelines: 'Natural uploaded recording',
      },
      musicDirection: {
        genreAndStyle: 'minimal modern synth',
        emotionalArc: 'steady',
        tempoBpmRange: '110 bpm',
        instrumentationPalette: ['synth pad'],
        duckingStrategy: 'duck under voiceover',
        musicPromptForSourcing: 'clean modern tech bed',
      },
      soundDesignDirection: {
        sonicSignature: 'clean',
        transitionAudioGrammar: 'subtle',
        spatialLayeringNotes: 'centered VO',
      },
      synchronizationPlan: {
        masterTimingDiscipline: 'transcript segment boundaries',
        keySyncPoints: [],
      },
    },
    downstreamIntegrationPath: {
      assetRequirementsCount: 2,
      recommendedSceneCompilerMode: 'freeform_ai_scene_compiler',
      timelineLayerMapping: {
        visualTrack: 'Video 1',
        graphicsAndTypographyTrack: 'Motion Overlays',
        voiceoverTrack: 'Voiceover',
        musicBedTrack: 'Music',
        sfxTrack: 'SFX',
      },
      notes: screenshotUrl,
    },
  };
}

async function runVerticalDemoVerification() {
  fs.mkdirSync(ARTIFACT_OUT_DIR, { recursive: true });
  console.log('=== Running Vertical Demo Audit & Export Verification (Zero Paid APIs) ===');

  // -------------------------------------------------------------------------
  // PART 1: Crop Math, Aspect-Aware Doctrine & Vision Bounds Checks
  // -------------------------------------------------------------------------
  const cropRect = computeCroppedMediaDrawRect({
    srcW: 1920,
    srcH: 1080,
    dstW: 1080,
    dstH: 1920,
    fit: 'cover',
    crop: { x: 52, y: 48, width: 44, height: 46 },
  });
  assert.ok(cropRect.isCropped, 'Crop math must report isCropped=true for sub-region');
  assert.ok(cropRect.sx >= 990 && cropRect.sy >= 510, 'Crop origin must track focusRegion percentages');
  assert.strictEqual(cropRect.destW, 1080, 'Cropped full-bleed cover draw must fill 1080px width');
  assert.strictEqual(cropRect.destH, 1920, 'Cropped full-bleed cover draw must fill 1920px height');

  // Aspect-ratio parameterization check (16:9, 1:1, 9:16 all dynamically computed)
  const sz169 = computeAspectSafeZones(1920, 1080, '16:9');
  const sz11 = computeAspectSafeZones(1080, 1080, '1:1');
  const sz916 = computeAspectSafeZones(1080, 1920, '9:16');
  assert.strictEqual(sz169.orientation, 'landscape');
  assert.strictEqual(sz11.orientation, 'square');
  assert.strictEqual(sz916.orientation, 'portrait');
  assert.notStrictEqual(sz169.bottomMarginPercent, sz916.bottomMarginPercent);
  const floors169 = computeReadableTypeFloors(1920, 1080);
  const floors720 = computeReadableTypeFloors(1280, 720);
  assert.ok(floors169.headlineMinPx > floors720.headlineMinPx, 'Type floors must scale dynamically with canvas dims');
  const doctrine169 = buildDemoProductionDoctrine({ width: 1920, height: 1080, aspectRatio: '16:9', voiceLed: true });
  assert.ok(doctrine169.includes('1920x1080 16:9 landscape'));
  assert.ok(doctrine169.includes('VOICEOVER MASTER CLOCK RULE'));

  // Vision prompt & empty-void checks
  const visionProviderSrc = fs.readFileSync(
    path.resolve(__dirname, '../../src/server/providers/vision/DeepInfraVisionProvider.ts'),
    'utf8'
  );
  assert.ok(!visionProviderSrc.includes('Ghaymah'), 'Removed client-specific Ghaymah example from vision prompt');
  assert.ok(!visionProviderSrc.includes('غيمة'), 'Removed client-specific Arabic example from vision prompt');

  const assetIntelSrc = fs.readFileSync(
    path.resolve(__dirname, '../../src/server/ai/creative-brain/CreativeAssetIntelligenceService.ts'),
    'utf8'
  );
  assert.ok(!/obsidian/i.test(assetIntelSrc), 'Removed obsidian empty-plate fallback from CreativeAssetIntelligenceService');

  const emptyVoidVerdict = evaluateVisionRubricDecision({
    scores: {
      subjectRelevance: 8,
      actionRelevance: 8,
      framingAngleMatch: 8,
      compositionFit: 8,
      cleanlinessNoTextWatermark: 9,
      moodSuitability: 8,
    },
    hasBakedInText: false,
    hardBlockers: ['empty_dark_void'],
  });
  assert.strictEqual(emptyVoidVerdict.approved, false, 'Empty dark void hard blocker must reject plate');

  const vision = new DeepInfraVisionProvider();
  const parsedAnalysis = (vision as any).parseAndValidateResponse(
    JSON.stringify({
      description: 'PulseFlow analytics UI dashboard',
      detectedRole: 'ui_screenshot',
      canonicalRole: 'screenshot',
      categories: ['app_screenshot'],
      semanticTags: ['dashboard', 'telemetry'],
      confidence: 0.94,
      objects: ['kpi card', 'latency chart'],
      purpose: 'Show live UI telemetry',
      visibleText: ['99.98%', '12ms Global P95'],
      readability: 'dense_small',
      regions: [
        { label: 'KPI Header', kind: 'ui_panel', x: 24, y: 6, width: 48, height: 42, priority: 'primary' },
        { label: 'Latency Chart', kind: 'chart', x: 52, y: 48, width: 44, height: 46, priority: 'secondary' },
      ],
      primaryRegion: { x: 24, y: 6, width: 48, height: 42 },
      suggestedFocusRegion: { x: 52, y: 48, width: 44, height: 46 },
    }),
    { contentHash: 'abc123', width: 1920, height: 1080, aspectRatio: '16:9', orientation: 'landscape', hasTransparency: false }
  );
  assert.strictEqual(parsedAnalysis.readability, 'dense_small');
  assert.deepStrictEqual(parsedAnalysis.suggestedFocusRegion, { x: 52, y: 48, width: 44, height: 46 });
  const assetAnalysis = visionResultToAssetAnalysis('asset_ui', '/shot.png', 'shot.png', parsedAnalysis);
  const prepared = prepareAssetsForCreativeBrain([
    {
      id: 'att_ui',
      assetId: 'asset_ui',
      name: 'shot.png',
      url: '/shot.png',
      mediaType: 'image',
      role: 'ui_screenshot',
      status: 'ready',
      analysis: assetAnalysis,
    } as any,
  ]);
  assert.deepStrictEqual(prepared.existingResolvedAssets.asset_ui.suggestedFocusRegion, {
    x: 52,
    y: 48,
    width: 44,
    height: 46,
  });
  console.log('  [PASS 1] Batch 1/2 contracts: crop math, aspect-aware doctrine, Vision regions, empty-void & no-obsidian verified');

  // -------------------------------------------------------------------------
  // PART 2: Build Real Uploaded MP3 + High-Res Multi-Panel UI Screenshot & Compile Voice-Led Plan
  // -------------------------------------------------------------------------
  const mp3Path = path.join(ARTIFACT_OUT_DIR, 'uploaded_narration.mp3');
  // Synthesize a genuine 6.60s MP3 with 3 distinct spoken cadence bands (0..2.2s, 2.2..4.5s, 4.5..6.6s)
  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      "aevalsrc='0.35*sin(2*PI*240*t)*lt(t,2.2) + 0.35*sin(2*PI*360*t)*gte(t,2.2)*lt(t,4.5) + 0.35*sin(2*PI*480*t)*gte(t,4.5)':s=48000:d=6.60",
      '-c:a',
      'libmp3lame',
      '-b:a',
      '128k',
      mp3Path,
    ],
    { stdio: 'pipe' }
  );
  const mp3Probe = runFfprobeJson(mp3Path);
  const mp3DurationSec = Number(mp3Probe.format?.duration || 6.6);
  assert.ok(mp3DurationSec >= 6.4 && mp3DurationSec <= 6.85, `Expected ~6.60s MP3, got ${mp3DurationSec}s`);

  const transcriptSegments = [
    { startSec: 0.0, endSec: 2.2, text: 'Monitor every region with ninety-nine point nine eight percent uptime.' },
    { startSec: 2.2, endSec: 4.5, text: 'Spot latency drops down to twelve milliseconds across your stack.' },
    { startSec: 4.5, endSec: Number(mp3DurationSec.toFixed(2)), text: 'Launch PulseFlow Cloud today.' },
  ];

  // Test CreativeBrainService transcript alignment + prompt builder
  const macroPrompt = CreativeBrainPromptBuilder.buildMacroPlanningMessages({
    brief: 'Launch PulseFlow telemetry demo',
    targetAudience: 'Engineers',
    videoPurpose: 'Product demo',
    language: 'en',
    durationSec: mp3DurationSec,
    platform: 'youtube',
    aspectRatio: '9:16',
    voiceLed: true,
    voiceoverTranscript: { durationSec: mp3DurationSec, segments: transcriptSegments },
  });
  assert.ok(macroPrompt[0].content.includes('VOICEOVER MASTER CLOCK RULE'));
  assert.ok(macroPrompt[1].content.includes('SUPPLIED VOICEOVER TRANSCRIPT SEGMENTS'));

  // Launch offline Chromium + Lab HTTP Server to draw crisp high-res screenshot & export real 9:16 MP4
  const mp3Buffer = fs.readFileSync(mp3Path);
  let screenshotPngBuffer = Buffer.alloc(0);

  const serverPre = await startLabServer({
    customFixtures: {
      '/fixtures/uploaded_narration.mp3': { buffer: mp3Buffer, contentType: 'audio/mpeg' },
    },
  });
  const browserPre = await launchOfflineLabBrowser({ viewport: { width: 1280, height: 1080 } });
  try {
    const prePage = await browserPre.context.newPage();
    await prePage.goto(serverPre.baseUrl, { waitUntil: 'load' });
    const dataUrl: string = await prePage.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 1920;
      c.height = 1080;
      const ctx = c.getContext('2d')!;
      // Dark cobalt sidebar + light clean dashboard canvas with LARGE sharp vector UI text inside target panels
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, 1920, 1080);
      // Left sidebar
      ctx.fillStyle = '#0B1220';
      ctx.fillRect(0, 0, 400, 1080);
      ctx.fillStyle = '#38BDF8';
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText('PulseFlow', 48, 96);

      // Focus Panel 1 (upper center: x=24%..72%, y=6%..48% => px 460..1382, py 65..518)
      ctx.fillStyle = '#16253D';
      ctx.fillRect(460, 65, 920, 450);
      ctx.strokeStyle = '#0EA5E9';
      ctx.lineWidth = 6;
      ctx.strokeRect(460, 65, 920, 450);
      ctx.fillStyle = '#7DD3FC';
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText('GLOBAL UPTIME CLUSTER', 520, 155);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 148px sans-serif';
      ctx.fillText('99.98%', 520, 325);
      ctx.fillStyle = '#34D399';
      ctx.font = 'bold 44px sans-serif';
      ctx.fillText('ALL 14 REGIONS HEALTHY', 520, 425);

      // Focus Panel 2 (lower right: x=52%..96%, y=48%..94% => px 998..1843, py 518..1015)
      ctx.fillStyle = '#0D2B2A';
      ctx.fillRect(998, 518, 845, 497);
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 6;
      ctx.strokeRect(998, 518, 845, 497);
      ctx.fillStyle = '#6EE7B7';
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText('P95 EDGE LATENCY', 1058, 608);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 156px sans-serif';
      ctx.fillText('12ms', 1058, 775);
      // Bold ascending green bars inside Panel 2
      ctx.fillStyle = '#10B981';
      for (let i = 0; i < 6; i++) {
        const bh = 80 + i * 24;
        ctx.fillRect(1058 + i * 115, 965 - bh, 72, bh);
      }
      return c.toDataURL('image/png');
    });
    screenshotPngBuffer = Buffer.from(dataUrl.split(',')[1], 'base64');
  } finally {
    await browserPre.close();
    await serverPre.close();
  }

  const server = await startLabServer({
    customFixtures: {
      '/fixtures/pulseflow_ui.png': { buffer: screenshotPngBuffer, contentType: 'image/png' },
      '/fixtures/uploaded_narration.mp3': { buffer: mp3Buffer, contentType: 'audio/mpeg' },
    },
  });
  const browser = await launchOfflineLabBrowser({ viewport: { width: 1280, height: 1080 } });
  try {
    const shotUrl = `${server.baseUrl}/fixtures/pulseflow_ui.png`;
    const audioUrl = `${server.baseUrl}/fixtures/uploaded_narration.mp3`;

    const plan = buildVoiceLedMockPlan(mp3DurationSec, transcriptSegments, shotUrl);
    const planValidation = validateCreativeProductionPlan(plan);
    assert.strictEqual(
      planValidation.valid,
      true,
      `Mock voice-led plan failed validator: ${JSON.stringify(planValidation.errors)}`
    );
    const compiled = SceneCompiler.compileProductionPlan(plan, {
      fpsOverride: 30,
      adjustDurationToVoiceover: true,
      strictDurationBudget: false,
      resolvedAssets: {
        asset_dashboard_1: {
          assetId: 'asset_dashboard_1',
          url: shotUrl,
          proxyUrl: shotUrl,
          mediaType: 'image',
          name: 'pulseflow_ui.png',
          provider: 'user_upload',
        },
      },
      resolvedVoiceovers: {
        scene_01: { url: audioUrl, proxyUrl: audioUrl, durationSec: 2.2 },
        scene_02: { url: audioUrl, proxyUrl: audioUrl, durationSec: 2.3 },
        scene_03: { url: audioUrl, proxyUrl: audioUrl, durationSec: Number((mp3DurationSec - 4.5).toFixed(3)) },
      },
    });

    // Assert Scene 1 & Scene 2 promoted user_upload UI screenshots to FULL-BLEED + tight crop + panZoom + VO 1.0x
    for (let i = 0; i < 2; i++) {
      const scDoc = compiled.scenes[i].document;
      const screenEl = scDoc.elements.find(
        (e) => e.type === 'image' && (e.src || '').includes('pulseflow_ui.png') && Boolean((e as any).crop)
      );
      assert.ok(screenEl, `Scene ${i + 1} must promote user screenshot to full-bleed image element`);
      assert.strictEqual(screenEl!.width, 1080, `Scene ${i + 1} screenshot must fill 1080px width`);
      assert.strictEqual(screenEl!.height, 1920, `Scene ${i + 1} screenshot must fill 1920px height`);
      assert.ok(screenEl!.mediaFit === 'cover' || screenEl!.mediaFit === 'contain');
      assert.ok(screenEl!.crop && screenEl!.crop.width < 60, `Scene ${i + 1} screenshot must carry tight focusRegion crop`);
      assert.ok(screenEl!.panZoom, `Scene ${i + 1} screenshot must retain motivated cameraMove panZoom`);
    }

    const voItems = compiled.masterTimelineItems.filter((it) => it.type === 'voice');
    assert.strictEqual(voItems.length, 3);
    for (const vo of voItems) {
      assert.strictEqual(vo.playbackRate, 1.0, `Voiceover playbackRate must remain 1.0 (never stretched), got ${vo.playbackRate}`);
    }
    assert.ok(Math.abs(compiled.scenes[0].durationSec - 2.2) < 0.05, 'Cut 1 must land at sentence 1 boundary (2.20s)');
    assert.ok(Math.abs(compiled.scenes[1].durationSec - 2.3) < 0.05, 'Cut 2 must land at sentence 2 boundary (4.50s)');

    // Also verify Native Timeline materialization preserves cropped full-bleed screenshot element
    const mat = materializeCreativeBrainToTimeline({
      plan,
      compiledProject: compiled,
      availableAssets: [
        {
          id: 'asset_dashboard_1',
          name: 'pulseflow_ui.png',
          mediaType: 'image',
          role: 'ui_screenshot',
          url: shotUrl,
        },
      ],
      resolvedAssets: {
        asset_dashboard_1: {
          assetId: 'asset_dashboard_1',
          url: shotUrl,
          proxyUrl: shotUrl,
          mediaType: 'image',
          name: 'pulseflow_ui.png',
          provider: 'user_upload',
        },
      },
    });
    assert.strictEqual(
      mat.status,
      'applied',
      `Materialization blocked: error=${mat.error} | planValid=${mat.readiness.planValid} | compiledValid=${mat.readiness.compiledValid} | compileErrors=${JSON.stringify(compiled.validation.errors)}`
    );
    const motionS2 = mat.timelineItems.find((it) => it.type === 'scene' && it.sceneId === 'scene_02');
    assert.ok(
      motionS2?.motionGraphics?.elements?.some((el) => el.type === 'image' && Boolean((el as any).crop)),
      'Materialized Native Timeline must keep cropped full-bleed screenshot inside editable MotionGraphicsDocument'
    );

    // Verify reframe_shot TargetedSceneCorrector path converts uncropped card scene into screen_detail crop
    const uncroppedPlan = structuredClone(plan);
    uncroppedPlan.scenes[1].visualMode = 'footage';
    delete uncroppedPlan.scenes[1].screenshotPlan;
    const reframedRes = TargetedSceneCorrector.applyDeterministicPreRenderRepairs({
      plan: uncroppedPlan,
      compiledProject: compiled,
      preRenderReport: {
        passed: false,
        score: 70,
        blockingIssues: [
          {
            sceneNumber: 2,
            sceneId: 'scene_02',
            code: 'UI_ILLEGIBLE_AT_MOBILE',
            severity: 'error',
            message: 'Latency KPI too small at phone size',
            recommendedAction: 'reframe_shot',
          },
        ],
        warnings: [],
        failingSceneIds: ['scene_02'],
        recommendedRepairsByScene: { scene_02: 'reframe_shot' },
        compositionReport: { valid: true, errorCount: 0, warningCount: 0 },
        audioReport: {
          passed: true,
          expectedVoiceovers: 0,
          boundVoiceovers: 0,
          boundSfx: 0,
          hasBackgroundMusic: false,
          voiceoverCoveragePercent: 100,
          totalDurationSec: mp3DurationSec,
          requestedDurationSec: mp3DurationSec,
          durationDeviationSec: 0,
          audioEndGapSec: 0,
          trailingSilenceSec: 0,
          loudnessTarget: {
            integratedLufs: -16,
            truePeakMaxDbTp: -1.0,
          },
          fatalErrors: [],
          warnings: [],
        },
        summary: 'Needs reframe',
      },
      reframeByScene: {
        scene_02: {
          focusRegion: { x: 52, y: 48, width: 44, height: 46 },
          suggestedMove: 'push_in',
          readableElement: '12ms Latency Chart',
        },
      },
      resolvedAssets: {
        asset_dashboard_1: {
          assetId: 'asset_dashboard_1',
          url: shotUrl,
          proxyUrl: shotUrl,
          mediaType: 'image',
          provider: 'user_upload',
        },
      },
      resolvedSceneBackdrops: {},
    });
    assert.ok(reframedRes.repairedSceneIds.includes('scene_02'), 'reframe_shot must repair scene_02');
    assert.strictEqual(reframedRes.plan.scenes[1].visualMode, 'screen_detail');
    assert.deepStrictEqual(reframedRes.plan.scenes[1].screenshotPlan?.focusRegion, {
      x: 52,
      y: 48,
      width: 44,
      height: 46,
    });
    console.log('  [PASS 2] Voice-led cuts, 1.0x narration rate, Native Timeline retention & reframe_shot repair verified');

    // -------------------------------------------------------------------------
    // PART 3: Real Browser WebCodecs 9:16 (1080x1920) MP4 Export + FFmpeg/FFprobe Audit
    // -------------------------------------------------------------------------
    console.log('3. Exporting real 9:16 (1080x1920 @ 30fps) MP4 via WebCodecs with uploaded MP3 narration...');
    const page = await browser.context.newPage();
    await page.goto(server.baseUrl, { waitUntil: 'load' });
    const totalFrames = Math.round(compiled.masterDocument.duration * 30);
    const exportRes = await page.evaluate(
      async ({ doc, width, height, fps, frames, mp3 }: {
        doc: any;
        width: number;
        height: number;
        fps: number;
        frames: number;
        mp3: string;
      }) => {
        const res = await (window as any).__LAB_PROBE_AND_EXPORT__(doc, width, height, fps, frames, mp3);
        const cr = (window as any).__MUEJAM_LAB__.CanvasRenderer;
        res.failedMedia = cr.getFailedMediaUrls ? cr.getFailedMediaUrls() : [];
        return res;
      },
      {
        doc: compiled.masterDocument,
        width: 1080,
        height: 1920,
        fps: 30,
        frames: totalFrames,
        mp3: audioUrl,
      }
    );

    assert.strictEqual(
      (exportRes.failedMedia || []).length,
      0,
      `Exported MP4 must have 0 failed media loads, got: ${JSON.stringify(exportRes.failedMedia)}`
    );

    assert.ok(
      exportRes.exportedMp4Base64 && !exportRes.exportError && exportRes.videoChunkCount > 0,
      `Real WebCodecs vertical MP4 export failed: ${exportRes.exportError || 'no chunks'}`
    );
    const outMp4Path = path.join(ARTIFACT_OUT_DIR, 'vertical_demo_9_16_exported.mp4');
    fs.writeFileSync(outMp4Path, Buffer.from(exportRes.exportedMp4Base64, 'base64'));

    const exportedProbe = runFfprobeJson(outMp4Path);
    const vStream = (exportedProbe.streams || []).find((s: any) => s.codec_type === 'video');
    const aStream = (exportedProbe.streams || []).find((s: any) => s.codec_type === 'audio');
    assert.ok(vStream, 'Exported vertical MP4 must contain video stream');
    assert.strictEqual(Number(vStream.width), 1080, 'Exported MP4 width must be 1080');
    assert.strictEqual(Number(vStream.height), 1920, 'Exported MP4 height must be 1920');
    assert.ok(aStream, 'Exported vertical MP4 must contain audio stream from uploaded MP3');
    const exportedDur = Number(exportedProbe.format?.duration || vStream.duration || 0);
    assert.ok(
      Math.abs(exportedDur - mp3DurationSec) <= 0.25,
      `Exported duration (${exportedDur.toFixed(2)}s) must match uploaded MP3 duration (${mp3DurationSec.toFixed(2)}s) without speed-fit`
    );

    // Extract frames directly from the exported MP4 (mid-scene + sentence boundary cuts)
    const frames = {
      s1_mid: path.join(ARTIFACT_OUT_DIR, 'exported_s1_1_1s.png'),
      cut1_before: path.join(ARTIFACT_OUT_DIR, 'exported_cut1_before_2_05s.png'),
      cut1_after: path.join(ARTIFACT_OUT_DIR, 'exported_cut1_after_2_40s.png'),
      s2_mid: path.join(ARTIFACT_OUT_DIR, 'exported_s2_3_35s.png'),
      cut2_before: path.join(ARTIFACT_OUT_DIR, 'exported_cut2_before_4_35s.png'),
      cut2_after: path.join(ARTIFACT_OUT_DIR, 'exported_cut2_after_4_80s.png'),
      s3_mid: path.join(ARTIFACT_OUT_DIR, 'exported_s3_5_60s.png'),
    };
    extractFramePng(outMp4Path, 1.1, frames.s1_mid);
    extractFramePng(outMp4Path, 2.05, frames.cut1_before);
    extractFramePng(outMp4Path, 2.4, frames.cut1_after);
    extractFramePng(outMp4Path, 3.35, frames.s2_mid);
    extractFramePng(outMp4Path, 4.35, frames.cut2_before);
    extractFramePng(outMp4Path, 4.8, frames.cut2_after);
    extractFramePng(outMp4Path, 5.6, frames.s3_mid);

    for (const fPath of Object.values(frames)) {
      assert.ok(fs.existsSync(fPath) && fs.statSync(fPath).size > 4000, `Missing extracted MP4 frame: ${fPath}`);
    }
    // Verify cut frames change right across sentence boundaries 2.20s and 4.50s
    assert.notStrictEqual(
      Buffer.compare(fs.readFileSync(frames.cut1_before), fs.readFileSync(frames.cut1_after)),
      0,
      'Frame must change cleanly across sentence 1 -> sentence 2 cut (2.20s)'
    );
    assert.notStrictEqual(
      Buffer.compare(fs.readFileSync(frames.cut2_before), fs.readFileSync(frames.cut2_after)),
      0,
      'Frame must change cleanly across sentence 2 -> sentence 3 cut (4.50s)'
    );

    console.log(
      `  [PASS 3] Real WebCodecs 9:16 MP4 exported & probed: ${outMp4Path} (${vStream.width}x${vStream.height} ${vStream.codec_name}, audio=${aStream.codec_name}, mp3=${mp3DurationSec.toFixed(2)}s, mp4=${exportedDur.toFixed(2)}s, frames=${Object.keys(frames).length})`
    );
  } finally {
    await browser.close();
    await server.close();
  }
}

runVerticalDemoVerification().catch((err) => {
  console.error('VERTICAL DEMO E2E VERIFICATION FAILED:', err);
  process.exit(1);
});
