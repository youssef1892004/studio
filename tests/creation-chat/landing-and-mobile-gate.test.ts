/**
 * Muejam Studio — Landing Composer, Creation-First Routing & Mobile Studio Gate Tests
 *
 * Zero-cost deterministic verification suite (no AI / DeepSeek / external HTTP calls):
 * 1. Viewport breakpoint rules (mobile < 768px vs desktop >= 768px).
 * 2. Project card destination routing (mobile -> AI Chat, desktop -> Studio).
 * 3. Brief title derivation (AR & EN truncation + fallback).
 * 4. Initial draftBrief & attachment persistence + post-send draftBrief clearing.
 * 5. Source-level invariants guarding against AI calls on landing submit, duplicate submit
 *    guards, static StudioPageClient imports in /studio/[id]/page.tsx, and /studio redirects.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  STUDIO_DESKTOP_MIN_WIDTH_PX,
  shouldAllowFullStudioViewport,
  resolveExistingProjectHref,
  deriveProjectTitleFromBrief,
  buildInitialDraftChatState,
} from '@/lib/creation-chat/landing-helpers';
import { buildMergedProjectBlocksPayload } from '@/lib/creation-chat/project-sync';
import { parseTimelineFromBlocksJson } from '@/components/studio/studio-page/utils/projectLoading';
import type { CreationChatAttachment } from '@/lib/types';

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(__dirname, '../..', relPath), 'utf8');
}

async function runSuite() {
  console.log('======================================================================');
  console.log('Muejam Studio — Landing Entry & Mobile Studio Gate Verification Suite');
  console.log('======================================================================\n');

  // 1. Viewport gate rules
  console.log('1. Verifying Studio viewport threshold (< 768px blocked, >= 768px allowed)...');
  assert.strictEqual(STUDIO_DESKTOP_MIN_WIDTH_PX, 768);
  for (const mobileW of [0, 320, 375, 390, 430, 767]) {
    assert.strictEqual(
      shouldAllowFullStudioViewport(mobileW),
      false,
      `Expected width ${mobileW}px to block full Studio`
    );
  }
  for (const desktopW of [768, 1024, 1280, 1440]) {
    assert.strictEqual(
      shouldAllowFullStudioViewport(desktopW),
      true,
      `Expected width ${desktopW}px to allow full Studio`
    );
  }
  assert.strictEqual(shouldAllowFullStudioViewport(Number.NaN), false);
  console.log('   OK');

  // 2. Existing project card routing
  console.log('2. Verifying responsive ProjectCard routing (mobile -> Creation Chat, desktop -> Studio)...');
  assert.strictEqual(
    resolveExistingProjectHref({ projectId: 'proj-1', locale: 'en', viewportWidthPx: 390 }),
    '/en/projects/proj-1/create'
  );
  assert.strictEqual(
    resolveExistingProjectHref({ projectId: 'proj-1', locale: 'ar', viewportWidthPx: 375 }),
    '/ar/projects/proj-1/create'
  );
  assert.strictEqual(
    resolveExistingProjectHref({ projectId: 'proj-1', locale: 'ar', viewportWidthPx: 430 }),
    '/ar/projects/proj-1/create'
  );
  assert.strictEqual(
    resolveExistingProjectHref({ projectId: 'proj-1', locale: 'ar', viewportWidthPx: 767 }),
    '/ar/projects/proj-1/create'
  );
  assert.strictEqual(
    resolveExistingProjectHref({ projectId: 'proj-1', locale: 'en', viewportWidthPx: 1440 }),
    '/en/studio/proj-1'
  );
  assert.strictEqual(
    resolveExistingProjectHref({ projectId: 'proj-1', locale: 'ar', viewportWidthPx: 768 }),
    '/ar/studio/proj-1'
  );
  console.log('   OK');

  // 3. Project title derivation
  console.log('3. Verifying project title derivation from AR/EN briefs...');
  assert.strictEqual(
    deriveProjectTitleFromBrief('Create a cinematic advertisement for my coffee brand.', 'en'),
    'Create a cinematic advertisement for my coffee brand'
  );
  assert.strictEqual(
    deriveProjectTitleFromBrief('  ', 'en'),
    'New AI Video Project'
  );
  assert.strictEqual(
    deriveProjectTitleFromBrief('', 'ar'),
    'مشروع فيديو جديد'
  );
  const longBrief =
    'Create a highly detailed cinematic launch video showcasing our cloud platform dashboard metrics and enterprise reliability for Arab developers everywhere';
  const derivedLong = deriveProjectTitleFromBrief(longBrief, 'en');
  assert.ok(derivedLong.length <= 60, `Expected <= 60 chars, got ${derivedLong.length}`);
  assert.ok(derivedLong.endsWith('…'));
  console.log('   OK');

  // 4. Draft persistence round-trip
  console.log('4. Verifying initial draftBrief & attachment persistence without AI calls...');
  const sampleAttachments: CreationChatAttachment[] = [
    {
      id: 'att-1',
      assetId: 'asset-uuid-1',
      name: 'brand-logo.png',
      mimeType: 'image/png',
      sizeBytes: 1200,
      mediaType: 'image',
      role: 'logo',
      url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/brand-logo.png',
      previewUrl: '/api/asset-proxy?url=brand-logo.png',
      status: 'ready',
      analysisStage: 'ready',
    },
    {
      id: 'att-empty',
      name: 'broken.png',
      mimeType: 'image/png',
      sizeBytes: 10,
      mediaType: 'image',
      role: 'supporting_visual',
      url: '',
      status: 'error',
    },
  ];
  const initialChat = buildInitialDraftChatState({
    draftBrief: '  أنشئ فيديو إعلاني احترافي لمنصة غيمة السحابية  ',
    attachments: sampleAttachments,
  });
  assert.strictEqual(initialChat.stage, 'collecting_brief');
  assert.strictEqual(initialChat.messages.length, 0);
  assert.strictEqual(initialChat.activeJobId, undefined);
  assert.strictEqual(initialChat.draftBrief, 'أنشئ فيديو إعلاني احترافي لمنصة غيمة السحابية');
  assert.strictEqual(initialChat.attachments.length, 1);
  assert.strictEqual(initialChat.attachments[0].id, 'att-1');

  const persistedBlocks = buildMergedProjectBlocksPayload({
    existingRawBlocksJson: {},
    parsedTimeline: null,
    aiMetadataPatch: {
      creationChat: initialChat,
      generationPrompt: initialChat.draftBrief,
    },
  });
  const parsed = parseTimelineFromBlocksJson(JSON.stringify(persistedBlocks));
  assert.strictEqual(parsed.aiMetadata?.creationChat?.draftBrief, initialChat.draftBrief);
  assert.strictEqual(parsed.aiMetadata?.creationChat?.attachments?.length, 1);
  console.log('   OK');

  // 5. Source invariants check across landing composer, routing entry points, and studio gate
  console.log('5. Verifying source invariants (no AI calls on landing, single-flight guards, hydration-safe gate)...');
  const landingComposerSrc = readWorkspaceFile('src/components/projects/LandingPromptComposer.tsx');
  assert.ok(landingComposerSrc.includes('submittingRef.current'), 'LandingPromptComposer needs synchronous ref lock');
  assert.ok(!landingComposerSrc.includes('/api/ai/creative-brain/plan'), 'LandingPromptComposer must NOT invoke planner API');
  assert.ok(!landingComposerSrc.includes('/api/creation-chat/jobs'), 'LandingPromptComposer must NOT enqueue AI jobs');
  assert.ok(landingComposerSrc.includes('persistCreationChatProjectState'));
  assert.ok(landingComposerSrc.includes('buildInitialDraftChatState'));

  const studioPageSrc = readWorkspaceFile('src/app/[locale]/studio/[id]/page.tsx');
  assert.ok(!studioPageSrc.includes('StudioPageClient'), 'studio/[id]/page.tsx must not statically import StudioPageClient');
  assert.ok(studioPageSrc.includes('StudioDesktopGate'));

  const gateSrc = readWorkspaceFile('src/components/studio/StudioDesktopGate.tsx');
  assert.ok(gateSrc.includes('ssr: false'), 'StudioDesktopGate must lazy-load StudioPageClient with ssr: false');
  assert.ok(gateSrc.includes("'checking'"), 'StudioDesktopGate must initialize viewport state symmetrically as checking');
  assert.ok(gateSrc.includes('/create'));

  const wizardSrc = readWorkspaceFile('src/components/CreateProjectWizard.tsx');
  assert.ok(!wizardSrc.includes('/studio/${'), 'CreateProjectWizard must not route new projects directly to /studio');
  assert.ok(wizardSrc.includes('/create'));
  assert.ok(wizardSrc.includes('submittingRef.current'));

  const templatesSrc = readWorkspaceFile('src/components/projects/templates/PersonalTemplatesView.tsx');
  assert.ok(!templatesSrc.includes('/studio/${'), 'PersonalTemplatesView must route instantiated projects to /create');
  assert.ok(templatesSrc.includes('/create'));
  assert.ok(templatesSrc.includes('instantiatingRef.current'));

  const projectsClientSrc = readWorkspaceFile('src/app/[locale]/projects/ProjectsClient.tsx');
  assert.ok(!projectsClientSrc.includes('zoom: 1.1'), 'ProjectsClient must not apply zoom: 1.1');
  assert.ok(!projectsClientSrc.includes('PopularFeaturesHero'), 'ProjectsClient should render LandingPromptComposer instead of PopularFeaturesHero');
  assert.ok(!projectsClientSrc.includes("router.push(`/studio/"), 'ProjectsClient handleCreateProject must not route to /studio');

  const newPageSrc = readWorkspaceFile('src/app/[locale]/projects/new/page.tsx');
  assert.ok(newPageSrc.includes('/projects?new=true') && newPageSrc.includes('uiLocale'), 'projects/new/page.tsx must preserve locale');

  console.log('   OK');
  console.log('\n======================================================================');
  console.log('ALL LANDING ENTRY & MOBILE STUDIO GATE UNIT CHECKS PASSED');
  console.log('======================================================================');
}

runSuite().catch((err) => {
  console.error('TEST SUITE FAILED:', err);
  process.exit(1);
});
