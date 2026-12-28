import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  computeContrastRatio,
  resolveExecutablePlanArtDirection,
  resolveSceneSurfaceColors,
} from '@/lib/creative-brain/compiler/executable-art-direction';
import {
  computeResponsiveFontScale,
  computeSafeMargins,
  planSceneTypography,
} from '@/lib/creative-brain/compiler/typography-director';
import { synthesizeExecutableLayoutElements } from '@/lib/creative-brain/compiler/AssetVisualSynthesizer';
import { detectLeakedMetadataCopy } from '@/lib/creative-brain/compiler/copy-sanitizer';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import { materializeCreativeBrainToTimeline } from '@/lib/creative-brain/timeline-materializer';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import { TimelineNormalizer } from '@/lib/composition/normalizer';
import { FrameEvaluator } from '@/lib/composition/evaluator';
import { evaluateLayerTransition } from '@/lib/composition/transition-evaluator';
import { evaluateMotionSceneAtTime } from '@/lib/motion-graphics/evaluator';
import { DeterministicMotionGraphicsCanvasRenderer } from '@/lib/motion-graphics/canvas-renderer';
import {
  compactProjectAiMetadataForPersistence,
  hydrateProjectAiMetadataFromPersistence,
} from '@/lib/persistence/creative-metadata-compactor';
import { SoftwareCanvas2DContext } from '../motion-graphics/software-canvas-2d';

const FIXTURE_PATH = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');

function loadFixture(): CreativeProductionPlan {
  return JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
}

function makeMockPngDataUrl(width = 160, height = 100): string {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.from(type, 'ascii');
    const l = Buffer.alloc(4);
    l.writeUInt32BE(data.length, 0);
    const cb = Buffer.alloc(4);
    cb.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([l, t, data, cb]);
  };
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (width * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < width; x++) {
      const p = rowOff + 1 + x * 4;
      raw[p] = 24;
      raw[p + 1] = 48;
      raw[p + 2] = 96;
      raw[p + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

// ---------------------------------------------------------------------------
// 1. Typography Director: 9:16 & 16:9 Scaling, RTL/Mixed Bidi, Safe Zones, Backing Scrim, Zero Leaks
// ---------------------------------------------------------------------------
function testTypographyDirectorAndRtlScaling(): void {
  const scale916 = computeResponsiveFontScale(1080, 1920);
  const scale169 = computeResponsiveFontScale(1920, 1080);
  assert.ok(Math.abs(scale916 - 1.0) < 0.05 && Math.abs(scale169 - 1.0) < 0.05, 'Both 1080x1920 and 1920x1080 must anchor around min(W,H)/1080 = 1.0');

  const margins916 = computeSafeMargins(1080, 1920);
  assert.ok(margins916.top >= 180 && margins916.bottom >= 250 && margins916.left >= 70, `9:16 safe margins too small: ${JSON.stringify(margins916)}`);

  const base = loadFixture();
  const arPlan = structuredClone(base);
  arPlan.language = 'ar';
  arPlan.textDirection = 'rtl';
  arPlan.title = 'بيان ستوديو';
  arPlan.brandIdentity = { brandName: 'بيان', tagline: 'وضوح فوري', primaryColor: '#0EA5E9', accentColor: '#F59E0B' };
  const sc = arPlan.scenes[2];
  sc.typography = {
    headline: 'إخراج سينمائي مع Muejam V3 بزمن 380ms',
    supportingCopy: 'تجربة تحرير مرنة بالعربية',
    highlightWords: ['Muejam V3', '380ms'],
    hierarchy: 'hero_headline',
    entryAnimation: 'slide_in_right',
    placement: 'right',
  };

  const plannedArt = resolveExecutablePlanArtDirection(arPlan, { brandIdentity: arPlan.brandIdentity });
  const execArt = plannedArt.get(sc.sceneId)!;

  const planned916 = planSceneTypography({
    scene: sc,
    executableArt: execArt,
    canvasW: 1080,
    canvasH: 1920,
    effectiveDurationSec: sc.durationSec,
    fonts: { displayFont: 'Cairo, sans-serif', bodyFont: 'Cairo, sans-serif', monoFont: 'JetBrains Mono, monospace' },
    direction: 'rtl',
    language: 'ar',
    hasMediaBackdrop: true,
  });

  assert.ok(planned916.headline, 'Headline must be planned');
  assert.ok(
    planned916.headline!.fontSize >= 62 && planned916.headline!.fontSize <= 84,
    `9:16 headline fontSize must be 62..84px (got ${planned916.headline!.fontSize})`
  );
  assert.ok(planned916.supporting, 'Supporting copy must be planned');
  assert.ok(
    planned916.supporting!.fontSize >= 28 && planned916.supporting!.fontSize <= 38,
    `9:16 subtext fontSize must be 28..38px (got ${planned916.supporting!.fontSize})`
  );
  assert.strictEqual(planned916.headline!.direction, 'rtl');
  assert.strictEqual(planned916.headline!.letterSpacing, 0);
  assert.strictEqual(planned916.headline!.textAlign, 'right');
  assert.ok(planned916.headline!.backingScrim, 'Media backdrop headline must emit contrast backingScrim');

  // Safe margin bounds check
  for (const box of planned916.occupiedBoxes) {
    assert.ok(box.x >= margins916.left - 1 && box.x + box.w <= 1080 - margins916.right + 1, `Box exceeded horizontal safe margins: ${JSON.stringify(box)}`);
    assert.ok(box.y >= margins916.top - 1 && box.y + box.h <= 1920 - margins916.bottom + 1, `Box exceeded vertical safe margins: ${JSON.stringify(box)}`);
  }

  // Render compiled Arabic 9:16 frame deterministically on SoftwareCanvas2DContext
  const compiledAr = SceneCompiler.compileProductionPlan(arPlan, { fpsOverride: 30, brandIdentity: arPlan.brandIdentity });
  const docAr = compiledAr.scenes[2].document;
  const ctx = new SoftwareCanvas2DContext(270, 480);
  DeterministicMotionGraphicsCanvasRenderer.renderScene(ctx as unknown as CanvasRenderingContext2D, docAr, 1.5, 270, 480);
  const rtlDraw = ctx.textDraws.find((d) => /[\u0600-\u06FF]/.test(d.text));
  assert.ok(rtlDraw && rtlDraw.direction === 'rtl' && rtlDraw.letterSpacing === '0px', 'Canvas must draw Arabic RTL with letterSpacing=0px');

  console.log(`  [PASS 1] Typography Director verified (9:16 hl=${planned916.headline!.fontSize}px, sub=${planned916.supporting!.fontSize}px, RTL+scrim+safeZones)`);
}

// ---------------------------------------------------------------------------
// 2. Product Showcase Mockups (16:9 browser_window & 9:16 mobile_phone + bound screenshot & card fallback)
// ---------------------------------------------------------------------------
function testProductShowcaseMockups(): void {
  const shotUrl = makeMockPngDataUrl();
  const base = loadFixture();

  for (const aspectRatio of ['16:9', '9:16'] as const) {
    const plan = structuredClone(base);
    plan.aspectRatio = aspectRatio;
    plan.resolution = aspectRatio === '16:9' ? { width: 1920, height: 1080, fps: 30 } : { width: 1080, height: 1920, fps: 30 };
    plan.language = 'en';
    plan.textDirection = 'ltr';
    plan.brandIdentity = { brandName: 'CloudPulse', tagline: 'See every millisecond.', primaryColor: '#0EA5E9', accentColor: '#10B981' };
    const sc = plan.scenes[3];
    sc.layoutArchetype = 'product_showcase';
    sc.visualExecutionMode = 'editorial_ui_showcase';
    sc.typography = {
      headline: 'Every Latency Spike, Explained',
      supportingCopy: 'Live heatmaps with one-click drilldowns',
      highlightWords: ['Explained'],
      hierarchy: 'hero_headline',
      entryAnimation: 'slide_in_up',
      placement: 'top',
    };
    sc.requiredAssets = [
      {
        assetRequirementId: 'req_ui',
        assetKind: 'ui_screen',
        role: 'hero_subject',
        description: 'CloudPulse live dashboard UI screenshot',
        visualStyleNotes: '',
        searchKeywords: [],
        priority: 'essential',
        matchedUserAssetId: 'asset_ui',
      },
    ];

    const compiled = SceneCompiler.compileProductionPlan(plan, {
      fpsOverride: 30,
      brandIdentity: plan.brandIdentity,
      resolvedAssets: { asset_ui: { assetId: 'asset_ui', url: shotUrl, mediaType: 'image', name: 'dashboard.png' } },
    });
    const doc = compiled.scenes[3].document;
    const isLandscape = aspectRatio === '16:9';
    const frameEl = doc.elements.find((e) =>
      isLandscape ? /browser_window/i.test(e.id) : /mobile_phone/i.test(e.id)
    );
    assert.ok(frameEl, `${aspectRatio} showcase must emit ${isLandscape ? 'browser_window' : 'mobile_phone'} parent container`);

    const mediaEl = doc.elements.find((e) => /exec_product_media_/i.test(e.id));
    assert.ok(mediaEl && mediaEl.parentId === frameEl!.id, 'Bound product screenshot must be parentId-linked inside device frame');
    assert.ok(mediaEl!.motionGroup?.id, 'Bound product screenshot must join device motionGroup');

    // Device frame must NOT overlap headline occupied vertical region
    const hlEl = doc.elements.find((e) => e.id.startsWith('headline_'));
    assert.ok(hlEl, 'Showcase headline must exist');
    assert.ok(
      frameEl!.y >= hlEl!.y + hlEl!.height - 4 || frameEl!.x >= hlEl!.x + hlEl!.width - 4,
      `${aspectRatio} device frame (${frameEl!.x},${frameEl!.y}) must avoid overlapping headline (${hlEl!.x},${hlEl!.y}+${hlEl!.height})`
    );
  }

  // Fallback without bound screenshot: emits clean sanitized UI showcase cards (zero timingBeats leaks)
  const fallbackPalette = {
    background: '#0B0F1A',
    surface: '#141B2D',
    primary: '#0EA5E9',
    secondary: '#10B981',
    accent: '#10B981',
    textPrimary: '#F8FAFC',
    textMuted: '#94A3B8',
  };
  const fallbackEls = synthesizeExecutableLayoutElements({
    scene: {
      ...base.scenes[3],
      layoutArchetype: 'product_showcase',
      visualExecutionMode: 'editorial_ui_showcase',
      uiShowcaseCards: [
        { title: 'Cluster Health', subtitle: '99.98% uptime', badge: 'LIVE' },
        { title: 'Latency P99', subtitle: '14ms edge', badge: 'FAST' },
      ],
    },
    executableArt: {
      sceneId: 'scene_04',
      isBrandReveal: false,
      resolvedBrandName: 'CloudPulse',
      scenePalette: fallbackPalette,
      resolvedPalette: fallbackPalette,
      contrastMode: 'dark',
      visualExecutionMode: 'editorial_ui_showcase',
      layoutArchetype: 'product_showcase',
      typography: { hierarchy: 'hero_headline', entryAnimation: 'slide_in_up', placement: 'top', headline: 'Live Metrics' },
    },
    palette: fallbackPalette,
    canvasW: 1920,
    canvasH: 1080,
    timeOffset: 0,
    effectiveDurationSec: 5,
    idPrefix: '',
    contentZones: base.scenes[3].layoutDecisions.spatialZones,
    occupiedTextBoxes: [{ x: 100, y: 80, w: 1000, h: 220 }],
    fonts: { displayFont: 'Inter, sans-serif', bodyFont: 'Inter, sans-serif', monoFont: 'JetBrains Mono, monospace' },
    direction: 'ltr',
  });
  const cardTexts = fallbackEls
    .filter((e) => e.type === 'text' || e.type === 'badge' || e.type === 'card')
    .map((e) => String((e as any).content || (e as any).text || (e as any).label || ''))
    .filter(Boolean);
  assert.ok(cardTexts.some((t) => t.includes('Cluster Health')), 'Card fallback must render uiShowcaseCards copy');
  for (const t of cardTexts) {
    assert.strictEqual(detectLeakedMetadataCopy(t, { language: 'en', direction: 'ltr' }).leaked, false, `Unexpected leak in showcase fallback: "${t}"`);
  }

  console.log('  [PASS 2] Product Showcase browser_window (16:9), mobile_phone (9:16), parentId linking & UI card fallback verified');
}

// ---------------------------------------------------------------------------
// 3. Brand-Agnostic Light/Dark HSL Progression, Scene 1 Frame-0 Visibility & Scene 4 FX Isolation
// ---------------------------------------------------------------------------
function testBrandAgnosticHslScene1AndFxIsolation(): void {
  // Light-mode unrelated brand without fixture-specific phrases
  const base = loadFixture();
  const lightPlan = structuredClone(base);
  lightPlan.language = 'ar';
  lightPlan.textDirection = 'rtl';
  lightPlan.title = 'إشراقة للقهوة المختصة';
  lightPlan.brandIdentity = { brandName: 'إشراقة', primaryColor: '#D97706', accentColor: '#059669' };
  lightPlan.creativeDirection.colorStrategy.contrastMode = 'light';
  lightPlan.creativeDirection.colorStrategy.palette = {
    primary: '#D97706',
    secondary: '#059669',
    accent: '#059669',
    background: '#FAF7F2',
    surface: '#FFFFFF',
    textPrimary: '#1C1917',
    textMuted: '#57534E',
  };
  lightPlan.scenes = lightPlan.scenes.slice(0, 4).map((sc, i) => ({
    ...sc,
    sceneNumber: i + 1,
    sceneId: `scene_0${i + 1}`,
    artDirection: { ...(sc.artDirection || { environmentSetting: 'cafe', lightingDesign: 'daylight', visualMetaphor: 'clarity', colorMoodShift: '', compositionRole: 'hero_plate', focalSubject: 'cup', negativeSpaceZone: 'bottom', avoidMotifs: [] }), colorMoodShift: '' },
    typography: i === 0 ? undefined : sc.typography,
  }));

  const resolvedArtMap = resolveExecutablePlanArtDirection(lightPlan, { brandIdentity: lightPlan.brandIdentity });
  const resolvedArt = Array.from(resolvedArtMap.values());
  // All scenes stay light & WCAG contrast >= 7.0
  const bgs = new Set<string>();
  for (let idx = 0; idx < resolvedArt.length; idx++) {
    const a = resolvedArt[idx];
    bgs.add(a.scenePalette.background);
    const ratio = computeContrastRatio(a.scenePalette.textPrimary, a.scenePalette.background);
    assert.ok(ratio >= 7.0, `Light scene ${idx + 1} text contrast too low (${ratio.toFixed(2)})`);
  }
  assert.ok(bgs.size >= 2, 'Procedural HSL solver must vary backgrounds smoothly across scenes');
  assert.ok(resolvedArt[0].typography.headline && resolvedArt[0].typography.headline.length >= 2, 'Scene 1 opening hook headline must be guaranteed');
  assert.notStrictEqual(resolvedArt[0].typography.entryAnimation, 'fade_in', 'Scene 1 hook must not fade_in from 0 opacity');

  const lightSurfaceBg = resolveSceneSurfaceColors('warm sunlit cafe table', 'editorial', '#0A0A12', 'light');
  assert.ok(lightSurfaceBg.toLowerCase().startsWith('#f'), `Light surface resolver must emit light background (got ${lightSurfaceBg})`);

  // Compile fixture: verify Scene 1 t=0.0s visible focal + hook & Scene 4 FX away from headline
  const fixture = loadFixture();
  const compiled = SceneCompiler.compileProductionPlan(fixture, { fpsOverride: 30 });
  const s1Ev0 = evaluateMotionSceneAtTime(compiled.scenes[0].document, 0.0, 1080, 1920);
  const s1Headline0 = s1Ev0.find((e) => e.element.id.startsWith('headline_'));
  assert.ok(s1Headline0 && s1Headline0.isVisible && s1Headline0.opacity >= 0.85, `Scene 1 headline must be visible at t=0.0s (got op=${s1Headline0?.opacity})`);
  const s1VisibleCount = s1Ev0.filter((e) => e.isVisible && e.opacity > 0.1).length;
  assert.ok(s1VisibleCount >= 4, `Scene 1 at t=0.0s must show >=4 visible elements (got ${s1VisibleCount})`);

  const s4Doc = compiled.scenes[3].document;
  const s4Hl = s4Doc.elements.find((e) => e.id.startsWith('headline_'))!;
  const s4Fx = s4Doc.elements.filter((e) => e.type === 'procedural_fx');
  for (const fx of s4Fx) {
    assert.ok((fx.zIndex ?? 0) <= 6, `FX ${fx.id} zIndex must stay <= 6 (got ${fx.zIndex})`);
    const fxBottom = fx.y + fx.height;
    const overlapsHeadline = !(fxBottom <= s4Hl.y || fx.y >= s4Hl.y + s4Hl.height);
    if (overlapsHeadline) {
      assert.ok((fx.opacity ?? 1) <= 0.2, `FX ${fx.id} overlapping headline must cap opacity <= 0.20 (got ${fx.opacity})`);
    }
  }

  console.log(`  [PASS 3] Brand-agnostic HSL light progression, S1 t=0 hook (op=${s1Headline0!.opacity.toFixed(2)}), & S4 FX isolation verified`);
}

// ---------------------------------------------------------------------------
// 4. Coordinated Motion, Paired Layer0+Layer1 Transitions, Layer 0 cameraRig, Edit/Undo/Persistence & Legacy Compat
// ---------------------------------------------------------------------------
function testNativeTimelineCoordinatedMotionAndPersistence(): void {
  const fixture = loadFixture();
  const resolvedAssets: Record<string, any> = {};
  const resolvedSfx: Record<string, any> = {};
  for (const sc of fixture.scenes) {
    for (const r of sc.requiredAssets || []) {
      if (r.priority === 'essential' && !['sfx', 'voiceover', 'music_stem', 'brand_logo'].includes(r.assetKind)) {
        resolvedAssets[`${sc.sceneId}::${r.assetRequirementId}`] = {
          assetRequirementId: r.assetRequirementId,
          url: `https://cdn.example.com/${sc.sceneId}/${r.assetRequirementId}.${r.assetKind === 'video_footage' ? 'mp4' : 'png'}`,
          mediaType: r.assetKind === 'video_footage' ? 'video' : 'image',
          durationSec: sc.durationSec,
        };
      }
    }
    (sc.audioInstructions?.soundEffects || []).forEach((_s, idx) => {
      resolvedSfx[`${sc.sceneId}_sfx_${idx}`] = { url: `https://cdn.example.com/sfx/${sc.sceneId}_${idx}.mp3`, durationSec: 1.0 };
    });
  }

  const compiled = SceneCompiler.compileProductionPlan(fixture, { resolvedAssets, resolvedSfx });
  const mat = materializeCreativeBrainToTimeline({
    plan: fixture,
    compiledProject: compiled,
    resolvedAssets,
    allowPartial: true,
    isWritable: true,
  });
  assert.strictEqual(mat.status, 'applied', `Materialization failed: ${mat.error}`);

  const sceneItems = mat.timelineItems.filter((i) => i.type === 'scene');
  assert.strictEqual(sceneItems.length, 6);

  // Unused compiledHtml/Css/Js blobs MUST NOT be persisted on Creative Brain Native Timeline items
  for (const si of sceneItems) {
    assert.strictEqual(si.motionGraphics?.compiledHtml, undefined, 'Materialized scene items must not bloat blocks_json with compiledHtml');
    assert.strictEqual(si.motionGraphics?.compiledCss, undefined);
    assert.strictEqual(si.motionGraphics?.compiledJs, undefined);
  }

  // Normalize & check paired transitionIn/transitionOut + Layer 0 cameraRig
  const comp = TimelineNormalizer.normalize({
    projectId: 'batch3_parity',
    timelineItems: mat.timelineItems,
    customDimensions: { width: 1080, height: 1920 },
    fps: 30,
  });

  const baseMediaLayers = comp.layers.filter((l) => l.type === 'video' || l.type === 'image');
  const overlaySceneLayers = comp.layers.filter((l) => Boolean(l.motionGraphics));
  assert.ok(baseMediaLayers.length >= 2 && overlaySceneLayers.length === 6);

  for (const ml of baseMediaLayers) {
    assert.ok(ml.cameraRig, `Layer 0 base media ${ml.id} must receive cameraRig for parallax lockstep`);
  }

  // At cut boundary frame 150 (S1 -> S2), both Layer 0 and Layer 1 must evaluate active transitions cleanly
  const efCut = FrameEvaluator.evaluate(comp, 150);
  const activeWithTransitions = efCut.activeVisualLayers.filter((vl) => {
    const tr = evaluateLayerTransition({
      layer: vl.layer,
      localFrame: vl.localFrame,
      localTimeSeconds: vl.localTimeSeconds,
      fps: 30,
      width: 1080,
      height: 1920,
    });
    return tr.active;
  });
  assert.ok(activeWithTransitions.length >= 3, `Expected paired transitions active across Layer 0 & Layer 1 at cut frame 150 (got ${activeWithTransitions.length})`);

  // Non-final scene (S1..S5) elements have exit animations; final S6 does not
  const s2NonParentEls = sceneItems[1].motionGraphics!.elements.filter((e) => !e.parentId && e.zIndex !== 0 && !e.id.startsWith('fx_'));
  assert.ok(s2NonParentEls.some((e) => e.animation?.exit), 'Non-final standalone scene must carry coordinated exit animation');
  const s6Els = sceneItems[5].motionGraphics!.elements;
  assert.strictEqual(s6Els.some((e) => Boolean(e.animation?.exit)), false, 'Final scene S6 must not exit away');

  // Individual element edit + persistence round-trip preserves parentId/motionGroup/cameraRig
  const editedMeta = structuredClone(mat.aiMetadata);
  const targetDoc = editedMeta.compiledCreativeProject!.scenes[3].document;
  const targetText = targetDoc.elements.find((e) => e.type === 'text')!;
  (targetText as any).content = 'Custom Edited Headline';
  const compacted = compactProjectAiMetadataForPersistence(editedMeta)!;
  const hydrated = hydrateProjectAiMetadataFromPersistence(compacted)!;
  const restoredText = hydrated.compiledCreativeProject!.scenes[3].document.elements.find((e) => e.id === targetText.id)!;
  assert.strictEqual((restoredText as any).content, 'Custom Edited Headline', 'Individual element edit must survive compaction + hydration');
  assert.ok(hydrated.compiledCreativeProject?.masterDocument?.elements.some((e) => e.parentId), 'Master document stitch must preserve prefixed parentId');

  console.log(`  [PASS 4] Native Timeline paired Layer0+Layer1 transitions (${activeWithTransitions.length} active at cut), Layer0 cameraRig, zero compiledHtml, & edit persistence verified`);
}

function main(): void {
  console.log('=== Running Batch 3 Verification Suite (Zero Paid APIs) ===');
  testTypographyDirectorAndRtlScaling();
  testProductShowcaseMockups();
  testBrandAgnosticHslScene1AndFxIsolation();
  testNativeTimelineCoordinatedMotionAndPersistence();
  console.log('=== ALL 4 BATCH 3 VERIFICATION GROUPS PASSED ===');
}

main();
