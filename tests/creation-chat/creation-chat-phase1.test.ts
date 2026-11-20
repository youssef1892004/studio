/**
 * Muejam Studio — Phase 1 AI Creation Chat Regression & Persistence Suite
 *
 * Zero-cost test suite (makes zero live DeepSeek V4 Pro API calls):
 * 1. Attachment categorization, Vision role mapping, and pre-generation removal.
 * 2. Multimodal asset preparation (Logo, Image, Video, Audio, Reference excerpt) + brand inference.
 * 3. Conversational brief & revision feedback builder for CreativeBrainService.
 * 4. Friendly non-technical Storyboard formatting (AR/EN) from real saved V4 Pro plan fixture.
 * 5. SceneCompiler compilation with user-uploaded existingResolvedAssets URL binding + Remotion compatibility.
 * 6. Non-destructive project blocks_json persistence sync preserving Studio timeline, layers, scenes,
 *    assetSlots, styleTokens, existing assetAnalyses, and sibling custom metadata keys.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AssetVisionAnalysis,
  CreationChatAttachment,
  CreationChatState,
  TimelineItem,
  TimelineLayer,
} from '@/lib/types';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import {
  buildCreativeBriefFromChat,
  buildFriendlyStoryboardView,
  inferAttachmentCategoryAndRole,
  mapAttachmentRoleFromVision,
  prepareAssetsForCreativeBrain,
} from '@/lib/creation-chat/chat-helpers';
import {
  buildMergedProjectBlocksPayload,
  reconcileHydratedCreationAttachments,
} from '@/lib/creation-chat/project-sync';
import { parseTimelineFromBlocksJson } from '@/components/studio/studio-page/utils/projectLoading';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import { MotionGraphicsToRemotionAdapter } from '@/remotion/adapters/MotionGraphicsToRemotionAdapter';
import { BrowserRenderCompatibilityAnalyzer } from '@/remotion/browser-render-compatibility';

const CANDIDATE_V4_PRO_FIXTURES = [
  process.env.V4_PRO_PLAN_PATH || '',
  path.resolve(__dirname, '../../scratch/ghaymah_v4_pro_import_ready.json'),
  'C:/Users/YOUSSEF/.gemini/antigravity/brain/98f8e40a-0ca4-4898-933d-64b55341c35b/creative-brain-examples/creative_plan_v4_pro_brief_b.json',
].filter(Boolean);

function loadSavedV4ProPlan(): CreativeProductionPlan {
  const found = CANDIDATE_V4_PRO_FIXTURES.find((p) => fs.existsSync(p));
  assert.ok(found, `Could not find saved V4 Pro fixture in: ${CANDIDATE_V4_PRO_FIXTURES.join(', ')}`);
  return JSON.parse(fs.readFileSync(found, 'utf8')) as CreativeProductionPlan;
}

async function runSuite() {
  console.log('======================================================================');
  console.log('Muejam Studio — Phase 1 AI Creation Chat Verification Suite');
  console.log('======================================================================\n');

  // 1. Attachment classification & Vision role mapping
  console.log('1. Verifying Attachment Classification & Vision Role Mapping...');
  const logoGuess = inferAttachmentCategoryAndRole('ghaymah-logo-dark.png', 'image/png');
  assert.deepStrictEqual(logoGuess, { mediaType: 'image', defaultRole: 'logo' });

  const heroGuess = inferAttachmentCategoryAndRole('server-rack.jpg', 'image/jpeg');
  assert.deepStrictEqual(heroGuess, { mediaType: 'image', defaultRole: 'supporting_visual' });

  const videoGuess = inferAttachmentCategoryAndRole('cluster-demo.mp4', 'video/mp4');
  assert.deepStrictEqual(videoGuess, { mediaType: 'video', defaultRole: 'main_footage' });

  const voiceGuess = inferAttachmentCategoryAndRole('founder-note.webm', 'audio/webm');
  assert.deepStrictEqual(voiceGuess, { mediaType: 'audio', defaultRole: 'voiceover' });

  const musicGuess = inferAttachmentCategoryAndRole('ambient-bgm-track.mp3', 'audio/mpeg');
  assert.deepStrictEqual(musicGuess, { mediaType: 'audio', defaultRole: 'music' });

  const refGuess = inferAttachmentCategoryAndRole('brand-guidelines.pdf', 'application/pdf');
  assert.deepStrictEqual(refGuess, { mediaType: 'reference', defaultRole: 'reference' });

  const uiVision: AssetVisionAnalysis = {
    assetId: 'asset-ui-1',
    status: 'completed',
    analyzedAt: '2026-11-18T12:00:00Z',
    modelVersion: 'qwen-vl-test',
    description: 'Telemetry UI dashboard showing 380ms latency chart',
    categories: ['app_screenshot'],
    semanticTags: ['telemetry', 'dashboard'],
    detectedRole: 'screenshot',
    legacyRole: 'ui_screenshot',
    brandName: 'Ghaymah Cloud',
    dominantColors: ['#0D1829', '#00B4D8'],
    confidence: 0.94,
  };
  assert.strictEqual(mapAttachmentRoleFromVision(uiVision, 'supporting_visual'), 'ui_screenshot');
  assert.strictEqual(mapAttachmentRoleFromVision(uiVision, 'logo'), 'logo');
  console.log('  [PASS] Attachment categorization & Vision role mapping verified.\n');

  // 2. Multimodal asset preparation, pre-gen removal & brief/revision building
  console.log('2. Verifying Multimodal Asset Prep, Brand Inference & Revision Brief...');
  const baseAttachments: CreationChatAttachment[] = [
    {
      id: 'att-logo',
      assetId: 'asset-logo-1',
      name: 'ghaymah-logo.png',
      url: 'https://s3.example.com/ghaymah-logo.png',
      mimeType: 'image/png',
      mediaType: 'image',
      role: 'logo',
      status: 'ready',
      analysis: {
        ...uiVision,
        assetId: 'asset-logo-1',
        detectedRole: 'logo',
        brandName: 'Ghaymah Cloud',
        dominantColors: ['#0062A8', '#00B4D8'],
      },
    },
    {
      id: 'att-ui',
      assetId: 'asset-ui-1',
      name: 'telemetry.png',
      url: 'https://s3.example.com/telemetry.png',
      mimeType: 'image/png',
      mediaType: 'image',
      role: 'ui_screenshot',
      status: 'ready',
      analysis: uiVision,
    },
    {
      id: 'att-video',
      assetId: 'asset-vid-1',
      name: 'datacenter.mp4',
      url: 'https://s3.example.com/datacenter.mp4',
      mimeType: 'video/mp4',
      mediaType: 'video',
      role: 'main_footage',
      status: 'ready',
    },
    {
      id: 'att-audio',
      assetId: 'asset-aud-1',
      name: 'voice-intro.mp3',
      url: 'https://s3.example.com/voice-intro.mp3',
      mimeType: 'audio/mpeg',
      mediaType: 'audio',
      role: 'voiceover',
      status: 'ready',
    },
    {
      id: 'att-ref',
      name: 'product-notes.md',
      url: 'https://s3.example.com/product-notes.md',
      mimeType: 'text/markdown',
      mediaType: 'reference',
      role: 'reference',
      status: 'ready',
      extractedTextSnippet: 'Highlight 380ms GPU cold-start and cost heatmaps.',
    },
  ];

  const prepFull = prepareAssetsForCreativeBrain(baseAttachments);
  assert.strictEqual(prepFull.availableAssets.length, 4); // logo + ui + video + audio
  assert.strictEqual(prepFull.inferredBrandIdentity.brandName, 'Ghaymah Cloud');
  assert.strictEqual(prepFull.inferredBrandIdentity.logoUrl, 'https://s3.example.com/ghaymah-logo.png');
  assert.strictEqual(prepFull.inferredBrandIdentity.primaryColor, '#0062A8');
  assert.strictEqual(prepFull.inferredBrandIdentity.accentColor, '#00B4D8');
  assert.ok(prepFull.existingResolvedAssets['asset-logo-1']?.url === 'https://s3.example.com/ghaymah-logo.png');
  assert.ok(prepFull.existingResolvedAssets['att-logo']?.url === 'https://s3.example.com/ghaymah-logo.png');
  assert.ok(prepFull.existingResolvedAssets['asset-vid-1']?.layerRole === 'atmospheric_backdrop');
  assert.ok(prepFull.referenceNotes?.includes('Highlight 380ms GPU cold-start'));
  assert.ok(prepFull.referenceNotes?.includes('voice-intro.mp3'));
  assert.ok(prepFull.assetAnalysesMap['asset-ui-1']?.confidence === 0.94);

  // Removing logo + reference before generation removes them from resolved assets & brand identity
  const afterRemoval = prepareAssetsForCreativeBrain(
    baseAttachments.filter((a) => a.id !== 'att-logo' && a.id !== 'att-ref')
  );
  assert.strictEqual(afterRemoval.existingResolvedAssets['asset-logo-1'], undefined);
  assert.strictEqual(afterRemoval.inferredBrandIdentity.logoUrl, undefined);

  const savedPlan = loadSavedV4ProPlan();
  const briefRes = buildCreativeBriefFromChat({
    projectId: 'proj-test-123',
    projectTitle: 'Ghaymah Cloud Launch',
    briefText: 'Launch video highlighting 380ms cold-start.',
    attachments: baseAttachments,
    durationSec: 45,
    aspectRatio: '16:9',
    language: 'bilingual',
    previousPlan: savedPlan,
    revisionFeedback: 'Make Scene 1 punchier and keep the logo visible.',
  });
  assert.strictEqual(briefRes.input.projectId, 'proj-test-123');
  assert.strictEqual(briefRes.input.aspectRatio, '16:9');
  assert.strictEqual(briefRes.input.platform, 'youtube');
  assert.ok(briefRes.input.brief.includes('Revision request for existing concept'));
  assert.ok(briefRes.input.brief.includes('Make Scene 1 punchier'));
  assert.ok(
    !briefRes.input.visualPreferences?.referenceNotes?.includes('Make Scene 1 punchier'),
    'revisionFeedback must not be duplicated into referenceNotes (cost/token efficiency)'
  );
  console.log('  [PASS] Multimodal asset prep, removal & conversational revision brief verified.\n');

  // 3. Friendly Storyboard Formatting (AR/EN) using real DeepSeek V4 Pro fixture
  console.log('3. Verifying Friendly Storyboard Formatting from Saved V4 Pro Plan...');
  const arBoard = buildFriendlyStoryboardView(savedPlan, 'ar');
  const enBoard = buildFriendlyStoryboardView(savedPlan, 'en');
  assert.strictEqual(arBoard.planId, savedPlan.planId);
  assert.strictEqual(arBoard.scenes.length, savedPlan.scenes.length);
  assert.strictEqual(enBoard.scenes.length, savedPlan.scenes.length);
  assert.strictEqual(arBoard.languageLabel, 'الإنجليزية');
  assert.strictEqual(enBoard.languageLabel, 'English');
  assert.ok(enBoard.paletteSwatches.length >= 2);
  for (const sc of enBoard.scenes) {
    assert.ok(sc.headline.trim().length > 0, `Scene ${sc.sceneNumber} missing headline`);
    assert.ok(sc.visualStory.trim().length > 0, `Scene ${sc.sceneNumber} missing visualStory`);
    assert.ok(!sc.visualStory.includes('"requiredAssets"'), 'Friendly storyboard must not leak raw plan JSON');
  }
  console.log(`  [PASS] Storyboard view rendered ${enBoard.scenes.length} friendly scenes for AR/EN UI.\n`);

  // 4. SceneCompiler compilation with user uploaded existingResolvedAssets + Remotion check
  console.log('4. Verifying SceneCompiler + User Asset Binding + Remotion Adapter...');
  const firstRequiredAsset = savedPlan.scenes.flatMap((s) => s.requiredAssets || []).find(Boolean);
  assert.ok(firstRequiredAsset, 'Saved V4 Pro plan must contain at least one requiredAsset');
  const compiled = SceneCompiler.compileProductionPlan(savedPlan, {
    resolvedAssets: {
      [firstRequiredAsset.assetRequirementId]: {
        assetId: firstRequiredAsset.assetRequirementId,
        url: 'https://s3.example.com/user-telemetry-override.png',
        mediaType: 'image',
        name: 'User Uploaded Telemetry Dashboard',
        provider: 'user_upload',
        layerRole: 'replace_zone',
      },
    },
  });

  assert.strictEqual(compiled.validation.valid, true, `Compiler errors: ${compiled.validation.errors.join('; ')}`);
  assert.strictEqual(compiled.scenes.length, savedPlan.scenes.length);
  const adaptedMaster = MotionGraphicsToRemotionAdapter.adapt(compiled.masterDocument);
  assert.ok(adaptedMaster.config.durationInFrames > 0);
  const compat = BrowserRenderCompatibilityAnalyzer.analyze({
    timelineItems: compiled.masterTimelineItems || [],
    motionDoc: compiled.masterDocument,
    settings: {
      width: compiled.width,
      height: compiled.height,
      fps: compiled.fps,
      duration: compiled.totalDurationSec,
    },
  });
  assert.strictEqual(compat.canRenderInBrowser, true);
  console.log('  [PASS] SceneCompiler + Remotion Adapter + WebCodecs compatibility verified.\n');

  // 5. Non-destructive Studio Project Persistence Sync (zero data loss)
  console.log('5. Verifying Non-Destructive Project Persistence Sync...');
  const { structureTimelineData } = await import('@/lib/timeline-adapters');
  const preExistingItems: TimelineItem[] = [
    {
      id: 'existing-clip-1',
      type: 'text',
      start: 0,
      duration: 4,
      content: 'Existing Title Layer',
      layerIndex: 0,
      textStyle: { fontSize: 42, color: '#FFFFFF' },
    },
  ];
  const preExistingLayers: TimelineLayer[] = [
    { id: 'layer-0', name: 'Main Track', type: 'text', order: 0, clips: [], isVisible: true, isLocked: false, isMuted: false },
    { id: 'layer-1', name: 'Overlay Track', type: 'visual', order: 1, clips: [], isVisible: true, isLocked: false, isMuted: false },
  ];
  const baseV2 = structureTimelineData(preExistingItems, 2, 'youtube', preExistingLayers, {
    scenes: [
      {
        sceneId: 'legacy-scene-1',
        name: 'Intro',
        order: 0,
        start: 0,
        duration: 4,
        narrativeStage: 'hook',
        linkedClipIds: ['existing-clip-1'],
      },
    ],
    assetSlots: {
      'slot-1': {
        slotId: 'slot-1',
        label: 'Hero Slot',
        allowedTypes: ['image'],
        fit: 'cover',
        isReplaced: false,
      },
    },
    styleTokens: {
      palette: { primary: '#112233', brand: '#223344', accent: '#00B4D8', background: '#050810' },
      typography: { headlineFont: 'Cairo', bodyFont: 'Cairo' },
    },
    aiMetadata: {
      assetAnalyses: {
        'existing-asset-1': {
          assetId: 'existing-asset-1',
          status: 'completed',
          analyzedAt: '2026-11-18T10:00:00Z',
          modelVersion: 'qwen-vl',
          description: 'Pre-existing studio media',
          categories: ['product_image'],
          semanticTags: ['studio'],
          detectedRole: 'product',
          confidence: 0.9,
        },
      },
      creativePlanHistory: [
        {
          planId: 'older-plan-1',
          title: 'Earlier Studio Draft',
          createdAt: '2026-11-18T10:00:00Z',
          sceneCount: 3,
          schemaVersion: '1.0.0',
        },
      ],
    },
    schemaRevision: '2.1',
  });
  const preExistingRawBlocksJson = {
    ...baseV2,
    aiDirectorJobs: [{ id: 'job-1', status: 'completed' }],
    aiAuditResult: { score: 92 },
    customStudioFlag: 'preserve-me',
  };

  const preParsed = parseTimelineFromBlocksJson(JSON.stringify(preExistingRawBlocksJson));
  assert.ok(preParsed, 'Pre-existing blocks_json should parse cleanly');

  const chatState: CreationChatState = {
    version: '1.0',
    stage: 'ready',
    attachments: baseAttachments,
    messages: [
      {
        id: 'msg-1',
        role: 'user',
        kind: 'brief_submission',
        content: 'Create a launch video for Ghaymah Cloud.',
        createdAt: '2026-11-18T23:55:00Z',
        attachments: baseAttachments,
      },
      {
        id: 'msg-2',
        role: 'assistant',
        kind: 'production_result',
        content: 'Your video is ready!',
        createdAt: '2026-11-18T23:56:00Z',
        planId: savedPlan.planId,
      },
    ],
    approvedPlanId: savedPlan.planId,
    approvedAt: '2026-11-18T23:55:30Z',
  };

  const mergedPayload = buildMergedProjectBlocksPayload({
    existingRawBlocksJson: preExistingRawBlocksJson,
    parsedTimeline: preParsed,
    aiMetadataPatch: {
      creationChat: chatState,
      creativeProductionPlan: savedPlan,
      compiledCreativeProject: compiled,
      assetAnalyses: prepFull.assetAnalysesMap,
    },
  });

  // Verify sibling custom keys preserved
  assert.strictEqual(mergedPayload.customStudioFlag, 'preserve-me');
  assert.deepStrictEqual(mergedPayload.aiDirectorJobs, [{ id: 'job-1', status: 'completed' }]);
  assert.deepStrictEqual(mergedPayload.aiAuditResult, { score: 92 });

  // Verify reload through Studio's real parseTimelineFromBlocksJson restores everything
  const rehydrated = parseTimelineFromBlocksJson(JSON.stringify(mergedPayload));
  assert.ok(rehydrated, 'Merged payload must rehydrate in Studio parser');
  assert.strictEqual(rehydrated.items.length, 1);
  assert.strictEqual(rehydrated.items[0].id, 'existing-clip-1');
  assert.strictEqual(rehydrated.layers?.length, 2);
  assert.strictEqual(rehydrated.scenes?.length, 1);
  assert.strictEqual(Object.keys(rehydrated.assetSlots || {}).length, 1);
  assert.strictEqual(rehydrated.styleTokens?.palette?.primary, '#112233');
  assert.ok(rehydrated.aiMetadata?.assetAnalyses?.['existing-asset-1'], 'Existing asset analysis lost!');
  assert.ok(rehydrated.aiMetadata?.assetAnalyses?.['asset-ui-1'], 'New chat asset analysis missing!');
  assert.strictEqual(rehydrated.aiMetadata?.creativePlanHistory?.length, 1);
  assert.strictEqual(rehydrated.aiMetadata?.creationChat?.messages.length, 2);
  assert.strictEqual(rehydrated.aiMetadata?.creativeProductionPlan?.planId, savedPlan.planId);
  assert.strictEqual(rehydrated.aiMetadata?.compiledCreativeProject?.scenes.length, savedPlan.scenes.length);

  // Verify composer tray attachment reconciliation never resurrects deleted or already-sent DB assets
  const trayBeforeChat = reconcileHydratedCreationAttachments({
    savedChat: null,
    existingProjectAssets: baseAttachments,
    excludedAssetIds: ['asset-aud-1'],
    assetAnalyses: prepFull.assetAnalysesMap,
  });
  assert.strictEqual(
    trayBeforeChat.length,
    baseAttachments.length - 1,
    'Excluded Studio asset must not appear in composer tray before chat begins'
  );
  assert.ok(!trayBeforeChat.some((a) => a.assetId === 'asset-aud-1'));

  const trayAfterChatSent = reconcileHydratedCreationAttachments({
    savedChat: {
      ...chatState,
      attachments: [],
    },
    existingProjectAssets: [
      ...baseAttachments,
      {
        id: 'att-fresh-unsent',
        assetId: 'asset-fresh-unsent',
        name: 'fresh-studio-asset.png',
        mimeType: 'image/png',
        url: 'https://s3.example.com/fresh-studio-asset.png',
        mediaType: 'image',
        role: 'supporting_visual',
        status: 'ready',
      },
    ],
    excludedAssetIds: ['asset-aud-1'],
    assetAnalyses: prepFull.assetAnalysesMap,
  });
  assert.strictEqual(
    trayAfterChatSent.length,
    1,
    'Previously sent message attachments and deleted items must stay out of bottom composer tray'
  );
  assert.strictEqual(trayAfterChatSent[0].id, 'att-fresh-unsent');

  console.log('  [PASS] Zero data loss & zero duplication verified across Studio + Creation Chat persistence.\n');

  console.log('======================================================================');
  console.log('ALL PHASE 1 AI CREATION CHAT REGRESSION TESTS PASSED');
  console.log('======================================================================');
}

runSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});
