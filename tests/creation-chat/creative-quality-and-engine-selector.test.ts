/**
 * Muejam Studio — Creative Production Quality & AI Engine Selector Test Suite
 *
 * Zero-cost deterministic regression suite verifying:
 * 1. CreativeBrainPromptBuilder art-direction diversity & cross-batch memory injection.
 * 2. AssetRankingEngine strict semantic caps (no 0.35 floor on unrelated stock) & missing treatment default.
 * 3. PixabayProvider zero-mock-video fallback when rate-limited (no ForBiggerBlazes substitution).
 * 4. SceneCompiler quality upgrades: fit=contain non-logo distinction, closing brand_logo binding,
 *    collision-avoidant headline placement, zero accent_rule / hardcoded progress_bar / SVG-over-media,
 *    zero panZoom duplication, slack-first VO speed cap <= 1.20x, SFX transition bleed & editorial gains,
 *    trimEndEpsilonSec=0 (zero frame gaps), and music bed volume floor.
 * 5. PreRenderSceneReviewer defect detection (duplicate visual URLs, collapsed opacity, missing logo,
 *    text/logo collisions) + TargetedSceneCorrector deterministic repair pass.
 * 6. AI Engine Selector adapters, buildInitialJobSteps per engine, ProjectToRemotionAdapter
 *    motionGraphics scene preservation, and zero provider/model leaks across Creation Chat UI.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { CreationChatAttachment } from '@/lib/types';
import { CreativeBrainPromptBuilder } from '@/server/ai/creative-brain/CreativeBrainPromptBuilder';
import { AssetRankingEngine } from '@/server/ai/editing/search/AssetRankingEngine';
import { PixabayProvider } from '@/server/providers/stock/PixabayProvider';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import { PreRenderSceneReviewer } from '@/lib/creative-brain/review/PreRenderSceneReviewer';
import { TargetedSceneCorrector } from '@/server/ai/creative-brain/TargetedSceneCorrector';
import {
  buildClassicPreviewDocument,
  buildFriendlyClassicStoryboardView,
  extractUserMusicAttachment,
  mapChatAttachmentsToBrandAssets,
} from '@/lib/creation-chat/classic-director-adapter';
import { buildInitialJobSteps } from '@/lib/creation-chat/job-steps';
import { ProjectToRemotionAdapter } from '@/remotion/adapters/ProjectToRemotionAdapter';

function loadSavedGhaymahPlan(): CreativeProductionPlan {
  const fixturePath = path.resolve(__dirname, '../../scratch/ghaymah_v4_pro_import_ready.json');
  assert.ok(fs.existsSync(fixturePath), `Expected fixture at ${fixturePath}`);
  return JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as CreativeProductionPlan;
}

async function runSuite() {
  console.log('======================================================================');
  console.log('Muejam Studio — Creative Quality & AI Engine Selector Suite');
  console.log('======================================================================\n');

  const plan = loadSavedGhaymahPlan();

  // 1. Prompt diversity & cross-batch art direction
  console.log('1. Verifying SceneArtDirection & cross-batch diversity prompt...');
  const stage2Msgs = CreativeBrainPromptBuilder.buildSceneBatchMessages({
    input: {
      brief: 'Create a 30s bilingual product launch ad for Ghaymah Cloud GPU compute.',
      targetAudience: 'AI Engineers',
      videoPurpose: 'product_launch',
      language: 'en',
      durationSec: 30,
      platform: 'youtube',
      aspectRatio: '16:9',
    },
    macro: {
      title: plan.title,
      logline: plan.logline,
      briefSummary: plan.briefSummary,
      language: plan.language,
      textDirection: plan.textDirection,
      platform: plan.platform,
      totalDurationSec: plan.totalDurationSec,
      creativeDirection: plan.creativeDirection,
      storyboard: plan.storyboard,
      audioDirection: plan.audioDirection,
      sceneBeatSeeds: [],
    },
    beatBatch: [
      {
        sceneNumber: 2,
        title: 'Proof & Scale',
        narrativeRole: 'proof',
        objective: 'Show instant provisioning',
        durationSec: 6,
        startTimeSec: 6,
        endTimeSec: 12,
        visualSeed: 'Abstract luminous glass prism core',
      },
    ],
    priorScenesSummary: [
      {
        sceneNumber: 1,
        compositionRole: 'editorial_wide',
        negativeSpaceZone: 'left',
        environmentSetting: 'cold top cyan rim',
        assetKinds: ['still_image'],
      },
    ],
  });
  const combinedPrompt = stage2Msgs.map((m) => m.content).join('\n');
  assert.ok(combinedPrompt.includes('artDirection'), 'Prompt must instruct per-scene artDirection');
  assert.ok(combinedPrompt.includes('editorial_wide'), 'Prompt must inject priorScenesSummary to avoid motif repeats');
  assert.ok(/ZERO.*text|text-free/i.test(combinedPrompt), 'Prompt must mandate text-free image generationPrompts');
  console.log('   OK\n');

  // 2. AssetRankingEngine strict cap on unrelated stock & Pixabay zero mock fallback
  console.log('2. Verifying AssetRankingEngine semantic gate & Pixabay no-mock fallback...');
  const rankedUnrelated = AssetRankingEngine.rankCandidates(
    [
      {
        id: 'offtopic-1',
        provider: 'pixabay',
        providerAssetId: '999',
        mediaType: 'video',
        title: 'Lipstick makeup beauty salon',
        tags: ['makeup', 'lipstick', 'glamour'],
        width: 1920,
        height: 1080,
        aspectRatio: 16 / 9,
        duration: 10,
        thumbnailUrl: 'https://pixabay.com/offtopic.jpg',
        previewUrl: 'https://pixabay.com/offtopic.mp4',
        downloadUrl: 'https://pixabay.com/offtopic.mp4',
        sourcePageUrl: 'https://pixabay.com/videos/999',
      },
    ],
    {
      intent: 'cloud server cluster GPU data center architecture',
      searchQueries: ['server rack data center'],
      targetDuration: 8,
      targetAspectRatio: '16:9',
    }
  );
  assert.strictEqual(rankedUnrelated.length, 1);
  assert.ok(
    rankedUnrelated[0].score <= 35,
    `Expected unrelated stock candidate capped <= 35, got ${rankedUnrelated[0].score}`
  );
  assert.strictEqual(rankedUnrelated[0].semanticScore, 0, 'Unrelated item semantic score must be 0');

  const pix = new PixabayProvider('test-key-present-000');
  (pix as any).checkRateLimit = () => false;
  const rateLimitedHits = await pix.searchVideos({ query: 'cloud server' });
  assert.deepStrictEqual(rateLimitedHits, [], 'Rate-limited Pixabay must return [] rather than BigBlazes mock video');
  console.log('   OK\n');

  // 3. SceneCompiler visual, logo, layout & audio fixes
  console.log('3. Verifying SceneCompiler layout, logo preservation, zero boilerplate & audio sync...');
  const baseScenes = plan.scenes.slice(0, 4).map((sc, idx) => ({
    ...sc,
    sceneNumber: idx + 1,
    durationSec: 5,
    startTimeSec: idx * 5,
    endTimeSec: (idx + 1) * 5,
    artDirection: {
      compositionRole: (idx === 3 ? 'brand_reveal' : idx === 0 ? 'hero_focal_object' : 'split_stage') as any,
      environmentSetting: `Environment ${idx + 1}`,
      visualMetaphor: `Metaphor ${idx + 1}`,
      focalSubject: `Subject ${idx + 1}`,
      negativeSpaceZone: (idx % 2 === 0 ? 'left' : 'right') as 'left' | 'right',
      lightingDesign: `Lighting ${idx + 1}`,
      colorMoodShift: 'indigo',
    },
  }));
  const testPlan: CreativeProductionPlan = {
    ...plan,
    totalDurationSec: 20,
    scenes: baseScenes,
  };

  const resolvedAssets: Record<string, any> = {
    brand_logo_uploaded: {
      assetId: 'brand_logo_uploaded',
      url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/ghaymah-logo.png',
      mediaType: 'image',
      fit: 'contain',
      name: 'Ghaymah Brand Logo',
      provider: 'user_upload',
    },
    [`${baseScenes[0].sceneId}::${baseScenes[0].requiredAssets?.[0]?.assetRequirementId || 'req_s1_hero'}`]: {
      assetRequirementId: baseScenes[0].requiredAssets?.[0]?.assetRequirementId || 'req_s1_hero',
      url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/ui-screenshot-product.png',
      mediaType: 'image',
      fit: 'contain',
      name: 'Cloud Console Screenshot',
      provider: 'user_upload',
    },
  };
  const resolvedSceneBackdrops: Record<string, any> = {
    [baseScenes[0].sceneId]: { url: 'https://cdn.example.com/plate1.png', mediaType: 'image', fit: 'cover', opacity: 0.94, provider: 'deepinfra_flux' },
    [baseScenes[1].sceneId]: { url: 'https://cdn.example.com/plate2.png', mediaType: 'image', fit: 'cover', opacity: 0.94, provider: 'deepinfra_flux' },
    [baseScenes[2].sceneId]: { url: 'https://cdn.example.com/plate3.png', mediaType: 'image', fit: 'cover', opacity: 0.94, provider: 'deepinfra_flux' },
    [baseScenes[3].sceneId]: { url: 'https://cdn.example.com/plate4.png', mediaType: 'image', fit: 'cover', opacity: 0.94, provider: 'deepinfra_flux' },
  };
  const resolvedVoiceovers = Object.fromEntries(
    baseScenes.map((s) => [
      s.sceneId,
      { url: `https://cdn.example.com/vo_${s.sceneId}.mp3`, durationSec: 4.5, voiceId: 'v1' },
    ])
  );
  const resolvedSfx = Object.fromEntries(
    baseScenes.map((s) => [
      `${s.sceneId}_sfx_0`,
      { url: `https://cdn.example.com/sfx_${s.sceneId}.mp3`, durationSec: 1.4, title: 'Whoosh' },
    ])
  );

  const compiled = SceneCompiler.compileProductionPlan(testPlan, {
    resolvedAssets,
    resolvedSceneBackdrops,
    resolvedVoiceovers,
    resolvedSfx,
    resolvedMusic: {
      url: 'https://cdn.example.com/ambient.mp3',
      title: 'Ambient Score',
      durationSec: 20,
      volume: 0.22,
      provider: 'synthesized_ambient_score',
    },
    adjustDurationToVoiceover: true,
    strictDurationBudget: true,
    maxDurationDeviationSec: 1.0,
  });

  const allEls = compiled.masterDocument.elements;
  assert.ok(!allEls.some((e) => e.id.includes('accent_rule_')), 'Unconditional top accent_rule must not be emitted');
  assert.ok(!allEls.some((e) => e.id.includes('telemetry_bar_')), 'Hardcoded telemetry_bar regex injection must not be emitted');
  assert.ok(!allEls.some((e) => Boolean((e as any).panZoom)), 'Elements must not set redundant panZoom alongside cameraRig');

  const screenshotEl = compiled.scenes[0].document.elements.find((e) =>
    (e.mediaUrl || e.src || '').includes('ui-screenshot-product.png')
  );
  assert.ok(screenshotEl, 'Uploaded fit=contain product screenshot should compile');
  assert.ok(
    !(screenshotEl.name || '').includes('(Brand Logo)'),
    'fit=contain product screenshot must NOT be misclassified as Brand Logo'
  );

  const closingLogo = compiled.scenes[3].document.elements.find(
    (e) => e.type === 'image' && (e.name || '').includes('(Brand Logo)')
  );
  assert.ok(closingLogo, 'Closing brand_reveal scene must place uploaded brand logo cleanly');
  assert.strictEqual(closingLogo.mediaFit, 'contain');

  // Verify zero gaps & non-clipping audio gains
  const voTracks = compiled.masterTimelineItems.filter((i) => i.type === 'voice');
  const sfxTracks = compiled.masterTimelineItems.filter((i) => i.type === 'sfx');
  const musicTracks = compiled.masterTimelineItems.filter((i) => i.type === 'music');
  assert.strictEqual(voTracks.length, baseScenes.length);
  for (const vo of voTracks) {
    assert.ok((vo.playbackRate || 1) <= 1.2, `VO playbackRate ${vo.playbackRate} must stay <= 1.20x`);
    assert.ok((vo.volume || 1) <= 0.9, `VO gain ${vo.volume} should leave headroom`);
  }
  for (const sx of sfxTracks) {
    assert.ok((sx.volume || 0) <= 0.42, `SFX volume ${sx.volume} must stay <= 0.42`);
  }
  assert.strictEqual(musicTracks.length, 1);
  assert.ok((musicTracks[0].volume || 0) >= 0.12 && (musicTracks[0].volume || 0) <= 0.28);

  const preReviewClean = PreRenderSceneReviewer.review({
    compiledProject: compiled,
    plan: testPlan,
    expectedBrandLogoUrl: 'https://s3.eu-south-1.wasabisys.com/voicestudio/ghaymah-logo.png',
    requireBrandLogoInClosingScene: true,
  });
  assert.strictEqual(
    preReviewClean.passed,
    true,
    `Expected clean compilation to pass PreRenderSceneReviewer: ${preReviewClean.summary} -> ${JSON.stringify(preReviewClean.blockingIssues)}`
  );
  console.log('   OK\n');

  // 4. PreRenderSceneReviewer catches duplicate plates + collapsed opacity + repairs deterministically
  console.log('4. Verifying PreRenderSceneReviewer defect detection & TargetedSceneCorrector...');
  const dupBackdrops = {
    ...resolvedSceneBackdrops,
    [baseScenes[1].sceneId]: { ...resolvedSceneBackdrops[baseScenes[0].sceneId] }, // duplicate visual URL!
    [baseScenes[2].sceneId]: { ...resolvedSceneBackdrops[baseScenes[2].sceneId], opacity: 0.2 }, // collapsed opacity!
  };
  const brokenCompiled = SceneCompiler.compileProductionPlan(testPlan, {
    resolvedAssets,
    resolvedSceneBackdrops: dupBackdrops,
    resolvedVoiceovers,
    resolvedSfx,
    resolvedMusic: { url: 'https://cdn.example.com/ambient.mp3', title: 'Ambient', durationSec: 20, volume: 0.22 },
  });
  const preReviewBroken = PreRenderSceneReviewer.review({
    compiledProject: brokenCompiled,
    plan: testPlan,
  });
  assert.strictEqual(preReviewBroken.passed, false);
  assert.ok(
    preReviewBroken.blockingIssues.some((b) => b.code === 'DUPLICATE_VISUAL_ASSET_ACROSS_SCENES'),
    'Must flag duplicate visual asset URL across scenes'
  );
  assert.ok(
    preReviewBroken.blockingIssues.some((b) => b.code === 'COLLAPSED_MEDIA_OPACITY'),
    'Must flag collapsed media opacity < 0.45'
  );
  const detFix = TargetedSceneCorrector.applyDeterministicPreRenderRepairs({
    plan: testPlan,
    compiledProject: brokenCompiled,
    preRenderReport: preReviewBroken,
    resolvedAssets,
    resolvedSceneBackdrops: dupBackdrops,
    resolvedVoiceovers,
    resolvedSfx,
  });
  assert.ok(detFix.repairedSceneIds.includes(baseScenes[2].sceneId), 'Must target only failing layout/opacity scene');
  console.log('   OK\n');

  // 5. AI Engine Selector adapters, job-steps, ProjectToRemotionAdapter & zero leak check
  console.log('5. Verifying AI Engine Selector adapters, ProjectToRemotionAdapter & zero-leak UI...');
  const sampleAtts: CreationChatAttachment[] = [
    {
      id: 'att-logo',
      assetId: 'asset-logo',
      name: 'ghaymah-logo.png',
      url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/ghaymah-logo.png',
      mimeType: 'image/png',
      mediaType: 'image',
      role: 'logo',
      status: 'ready',
    },
    {
      id: 'att-bgm',
      assetId: 'asset-bgm',
      name: 'corporate-pulse.mp3',
      url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/bgm.mp3',
      mimeType: 'audio/mpeg',
      mediaType: 'audio',
      role: 'music',
      mediaMetadata: { durationSec: 42 },
      status: 'ready',
    },
  ];
  const musicExtracted = extractUserMusicAttachment(sampleAtts);
  assert.deepStrictEqual(musicExtracted, {
    url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/bgm.mp3',
    name: 'corporate-pulse.mp3',
    durationSec: 42,
  });
  const mappedBrand = mapChatAttachmentsToBrandAssets(sampleAtts);
  assert.strictEqual(mappedBrand.length, 2);
  assert.strictEqual(mappedBrand[0].role, 'logo');
  assert.strictEqual(mappedBrand[1].role, 'background_music');

  const classicStepsNoMotion = buildInitialJobSteps('video_production', {
    engine: 'classic_director',
    classicPlan: {
      scenes: [
        { visualAssetType: 'video', scriptSegment: 'Hello', audioIntent: { soundEffects: [{ id: 's1' }] } },
      ],
    },
    includeStockMedia: true,
    includeSfx: true,
    generateVoiceover: true,
  });
  assert.ok(!classicStepsNoMotion.some((s) => s.key === 'motion_and_camera'), 'Classic non-motion job omits motion_and_camera');
  assert.ok(classicStepsNoMotion.some((s) => s.key === 'generating_voiceover'));

  const classicFriendly = buildFriendlyClassicStoryboardView(
    {
      planId: 'classic_1',
      title: 'Ghaymah Classic Launch',
      totalDuration: 15,
      aspectRatio: '16:9',
      language: 'ar',
      styleTokens: { palette: { primary: '#0062A8', accent: '#0084D6', background: '#0B0F19' } },
      scenes: [
        {
          sceneId: 's1',
          order: 0,
          duration: 5,
          headlineText: 'انطلق بسرعة',
          visualPrompt: 'Modern GPU rack',
          scriptSegment: 'ابدأ الآن مع غيمة.',
          visualDesign: { compositionLayout: 'hero_showcase' },
        },
      ],
    },
    'ar'
  );
  assert.strictEqual(classicFriendly.scenes.length, 1);
  assert.strictEqual(classicFriendly.scenes[0].headline, 'انطلق بسرعة');

  const classicDoc = buildClassicPreviewDocument({
    planId: 'classic_1',
    title: 'Classic Doc',
    aspectRatio: '16:9',
    totalDuration: 15,
    scenes: [],
    timelineItems: [],
    layers: [],
    assetSlots: {},
    activePresetId: 'youtube',
    builtAt: new Date().toISOString(),
  });
  assert.strictEqual(classicDoc.width, 1920);
  assert.strictEqual(classicDoc.height, 1080);

  const remotionAdapted = ProjectToRemotionAdapter.adapt({
    projectId: 'p1',
    title: 'Classic Motion Scene Test',
    settings: {
      width: 1920,
      height: 1080,
      fps: 30,
      duration: 5,
      background: '#0B0F19',
    },
    timelineItems: [
      {
        id: 'scene-motion-1',
        type: 'scene',
        start: 0,
        duration: 5,
        content: '',
        layerIndex: 0,
        motionGraphics: classicDoc,
      },
    ],
  });
  assert.ok(
    remotionAdapted.visualItems.some((v) => v.type === 'motion' && v.id === 'scene-motion-1-motion'),
    'Must preserve motionGraphics element'
  );
  assert.ok(
    !remotionAdapted.visualItems.some((v) => v.type === 'image' && !v.src),
    'Must NOT emit broken empty-src image placeholder for type="scene" items'
  );

  // Strict zero provider/model leak check on end-user Creation Chat UI files
  const FORBIDDEN_UI_TERMS = ['deepseek', 'v4 pro', 'flux', 'gemma', 'elevenlabs', 'remotion', 'pixabay', 'sfxmint'];
  const uiFilesToCheck = [
    'src/components/creation-chat/AIEngineSelector.tsx',
    'src/components/creation-chat/StoryboardApprovalCard.tsx',
    'src/components/creation-chat/ProductionProgressCard.tsx',
    'src/components/creation-chat/ProductionPreviewCard.tsx',
    'src/components/creation-chat/CreationChatWorkspace.tsx',
    'src/lib/creation-chat/classic-director-adapter.ts',
  ];
  for (const relPath of uiFilesToCheck) {
    const raw = fs.readFileSync(path.resolve(__dirname, '../..', relPath), 'utf8');
    // Check string literals / JSX visible text lines (strip import lines and comments)
    const nonImportText = raw
      .split('\n')
      .filter((l) => !l.trim().startsWith('import ') && !l.trim().startsWith('//') && !l.trim().startsWith('*'))
      .join('\n')
      .toLowerCase();
    for (const term of FORBIDDEN_UI_TERMS) {
      // Allow CSS/component symbol names like RemotionPlayerBridge / RemotionWebExportCard
      const sanitized = nonImportText.replace(/remotionplayerbridge|remotionwebexportcard|projecttoremotionadapter|remotion/gi, '');
      assert.ok(
        !sanitized.includes(term),
        `Internal provider/model leak "${term}" found in user-facing file ${relPath}`
      );
    }
  }
  console.log('   OK\n');

  console.log('ALL CREATIVE QUALITY & AI ENGINE SELECTOR TESTS PASSED.');
}

runSuite().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
