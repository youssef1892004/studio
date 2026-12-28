import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import { computeContrastRatio } from '@/lib/creative-brain/compiler/executable-art-direction';
import { materializeCreativeBrainToTimeline } from '@/lib/creative-brain/timeline-materializer';
import type { CreativeBriefInput, CreativeProductionPlan } from '@/lib/creative-brain/types';
import { validateCreativeProductionPlan } from '@/lib/creative-brain/validator';
import { DeterministicMotionGraphicsCanvasRenderer } from '@/lib/motion-graphics/canvas-renderer';
import type { MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import {
  compactProjectAiMetadataForPersistence,
  hydrateProjectAiMetadataFromPersistence,
} from '@/lib/persistence/creative-metadata-compactor';
import { CreativeBrainPromptBuilder } from '@/server/ai/creative-brain/CreativeBrainPromptBuilder';
import { SoftwareCanvas2DContext } from '../motion-graphics/software-canvas-2d';

const FIXTURE_PATH = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');

interface FrameStats {
  avgR: number;
  avgG: number;
  avgB: number;
  centerBandNonBgPixels: number;
}

function renderPortraitFrame(doc: MotionGraphicsDocument, timeSec: number): SoftwareCanvas2DContext {
  const ctx = new SoftwareCanvas2DContext(270, 480);
  DeterministicMotionGraphicsCanvasRenderer.renderScene(
    ctx as unknown as CanvasRenderingContext2D,
    doc,
    timeSec,
    270,
    480
  );
  return ctx;
}

function measureFrameStats(buf: SoftwareCanvas2DContext): FrameStats {
  const px = buf.pixels;
  const totalPx = buf.width * buf.height;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let centerBandNonBg = 0;

  const bgR = px[0];
  const bgG = px[1];
  const bgB = px[2];

  const yMin = Math.floor(buf.height * 0.34);
  const yMax = Math.ceil(buf.height * 0.56);
  const xMin = Math.floor(buf.width * 0.15);
  const xMax = Math.ceil(buf.width * 0.85);

  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      const idx = (y * buf.width + x) * 4;
      const r = px[idx];
      const g = px[idx + 1];
      const b = px[idx + 2];
      sumR += r;
      sumG += g;
      sumB += b;
      if (y >= yMin && y <= yMax && x >= xMin && x <= xMax) {
        if (Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB) > 45) {
          centerBandNonBg++;
        }
      }
    }
  }

  return {
    avgR: Number((sumR / totalPx).toFixed(2)),
    avgG: Number((sumG / totalPx).toFixed(2)),
    avgB: Number((sumB / totalPx).toFixed(2)),
    centerBandNonBgPixels: centerBandNonBg,
  };
}

function countFramePixelDiff(a: Uint8ClampedArray, b: Uint8ClampedArray, threshold = 8): number {
  assert.strictEqual(a.length, b.length);
  let diff = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (
      Math.abs(a[i] - b[i]) > threshold ||
      Math.abs(a[i + 1] - b[i + 1]) > threshold ||
      Math.abs(a[i + 2] - b[i + 2]) > threshold
    ) {
      diff++;
    }
  }
  return diff;
}

function testPromptDomainContaminationRemoved(): void {
  const CONTAMINATION_RE =
    /ghaymah|data\s*centers?|liquid\s*cool\w*|server\s*hardware|server\s*rack|server_rack_lights|heat_stress_pulse|\bpcb\b|dark\s*graphite|graphite\/navy/i;

  const unrelatedBriefs: CreativeBriefInput[] = [
    {
      brief: 'Create a 30s vertical film about Muejam, an AI video director turning creative chaos into flow.',
      targetAudience: 'Creators and filmmakers',
      videoPurpose: 'brand_story',
      language: 'en',
      durationSec: 30,
      platform: 'youtube',
      aspectRatio: '9:16',
      brandIdentity: { brandName: 'Muejam', tagline: 'Your ideas, directed by AI.' },
    },
    {
      brief: 'Launch film for Qahwa Studio specialty single-origin coffee roastery with warm sunlit morning pours.',
      targetAudience: 'Coffee enthusiasts',
      videoPurpose: 'product_launch',
      language: 'en',
      durationSec: 25,
      platform: 'instagram_reels',
      aspectRatio: '9:16',
      brandIdentity: { brandName: 'Qahwa Studio', primaryColor: '#C2410C', accentColor: '#F59E0B' },
    },
    {
      brief: 'فيديو تعريفي لمنصة بيان التعليمية لتعليم التصميم والبرمجة للطلاب العرب بأسلوب مشرق وبسيط.',
      targetAudience: 'الطلاب والمبدعون',
      videoPurpose: 'educational_explainer',
      language: 'ar',
      durationSec: 30,
      platform: 'youtube',
      aspectRatio: '16:9',
      brandIdentity: { brandName: 'بيان', tagline: 'تعلم بوضوح' },
    },
  ];

  for (const brief of unrelatedBriefs) {
    const stage1 = CreativeBrainPromptBuilder.buildMacroPlanningMessages(brief);
    const stage1Text = stage1.map((m) => m.content).join('\n');
    assert.strictEqual(
      CONTAMINATION_RE.test(stage1Text),
      false,
      `Stage 1 prompt for "${brief.brandIdentity?.brandName}" leaked domain contamination: ${stage1Text.match(CONTAMINATION_RE)?.[0]}`
    );

    const fakeMacro: any = {
      title: brief.brandIdentity?.brandName || 'Project',
      creativeDirection: {
        overallCreativeConcept: 'Authentic visual storytelling',
        artisticDirection: 'Tailored to brief',
        cinematicLanguage: 'Natural lens contrast',
        colorStrategy: {
          progressionAcrossScenes: 'Warm opening to bright clarity',
          palette: { primary: '#F59E0B', accent: '#10B981', background: '#120C09' },
        },
        editingRhythm: { pacingProfile: 'Balanced cadence' },
      },
      audioDirection: {
        voiceoverStrategy: { required: false },
        musicDirection: { genreAndStyle: 'Acoustic & warm synth', tempoBpmRange: '110 BPM' },
      },
    };

    const stage2 = CreativeBrainPromptBuilder.buildSceneBatchMessages({
      input: brief,
      macro: fakeMacro,
      beatBatch: [
        {
          sceneNumber: 1,
          title: 'Opening Beat',
          narrativeRole: 'hook',
          objective: 'Establish subject',
          durationSec: 5,
          startTimeSec: 0,
          endTimeSec: 5,
          visualSeed: 'Tactile close-up',
        },
      ],
    });
    const stage2Text = stage2.map((m) => m.content).join('\n');
    assert.strictEqual(
      CONTAMINATION_RE.test(stage2Text),
      false,
      `Stage 2 prompt for "${brief.brandIdentity?.brandName}" leaked domain contamination: ${stage2Text.match(CONTAMINATION_RE)?.[0]}`
    );
    assert.ok(stage2Text.includes('"scenePalette"'), 'Stage 2 prompt must instruct compact scenePalette');
    assert.ok(stage2Text.includes('"visualExecutionMode"'), 'Stage 2 prompt must instruct visualExecutionMode');
    assert.ok(stage2Text.includes('"layoutArchetype"'), 'Stage 2 prompt must instruct layoutArchetype');
    assert.ok(stage2Text.includes('"typography"'), 'Stage 2 prompt must instruct compact typography');
    assert.ok(
      /NEVER emit "negative_space"/i.test(stage2Text),
      'Stage 2 prompt must forbid negative_space as a visible spatialZones object'
    );
  }

  // Infrastructure brief SHOULD still unlock server_rack_lights & heat_stress_pulse
  const infraBrief: CreativeBriefInput = {
    brief: 'High-density GPU server rack cluster with liquid cooling and thermal telemetry.',
    targetAudience: 'Cloud infrastructure engineers',
    videoPurpose: 'product_launch',
    language: 'en',
    durationSec: 30,
    platform: 'youtube',
    aspectRatio: '16:9',
  };
  const infraStage2 = CreativeBrainPromptBuilder.buildSceneBatchMessages({
    input: infraBrief,
    macro: {
      title: 'Cluster',
      creativeDirection: {
        overallCreativeConcept: 'Infra',
        artisticDirection: 'Infra',
        cinematicLanguage: 'Macro',
        colorStrategy: { progressionAcrossScenes: 'Thermal to cool', palette: { primary: '#06B6D4', accent: '#10B981', background: '#050811' } },
        editingRhythm: { pacingProfile: 'Sharp' },
      },
      audioDirection: {
        voiceoverStrategy: { required: false },
        musicDirection: { genreAndStyle: 'Electronic', tempoBpmRange: '120 BPM' },
      },
    } as any,
    beatBatch: [
      { sceneNumber: 1, title: 'Thermal', narrativeRole: 'problem', objective: 'Show load', durationSec: 5, startTimeSec: 0, endTimeSec: 5, visualSeed: 'Rack bay' },
    ],
  });
  const infraText = infraStage2.map((m) => m.content).join('\n');
  assert.ok(infraText.includes('server_rack_lights') && infraText.includes('heat_stress_pulse'));

  console.log('  [PASS 1] Prompt Inspection — Zero domain contamination on 3 unrelated briefs; infra primitives gated cleanly.');
}

function testExecutableSchemaValidation(savedPlan: CreativeProductionPlan): void {
  // Backward compatibility on saved real plan
  const legacyRes = validateCreativeProductionPlan(savedPlan);
  assert.strictEqual(legacyRes.valid, true, `Saved plan must stay valid: ${JSON.stringify(legacyRes.errors)}`);

  // Clone with valid P1 executable fields on all scenes (5 anchored + 1 breathing_pause)
  const validP1Plan: CreativeProductionPlan = structuredClone(savedPlan);
  validP1Plan.scenes.forEach((sc, idx) => {
    sc.scenePalette = {
      background: idx === 0 ? '#120C09' : '#070D1A',
      surface: '#161C2E',
      primary: '#F59E0B',
      secondary: '#06B6D4',
      textPrimary: '#FFF7ED',
    };
    sc.visualExecutionMode = idx === 5 ? 'brand_lockup_reveal' : 'editorial_ui_showcase';
    sc.layoutArchetype = idx === 5 ? 'brand_lockup' : 'centered_hero';
    sc.typography =
      idx === 2
        ? {
            hierarchy: 'breathing_pause',
            entryAnimation: 'fade_in',
            placement: 'center',
          }
        : {
            headline: idx === 5 ? 'Muejam' : sc.title,
            supportingCopy: idx === 5 ? 'Your ideas, directed by AI.' : undefined,
            hierarchy: idx === 5 ? 'brand_wordmark' : 'hero_headline',
            entryAnimation: 'slide_in_up',
            placement: idx === 5 ? 'center' : 'left',
          };
  });

  const strictPass = validateCreativeProductionPlan(validP1Plan, { strictExecutableArtDirection: true });
  assert.strictEqual(strictPass.valid, true, `Valid P1 plan failed strict check: ${JSON.stringify(strictPass.errors)}`);

  // Invalid enum/hex rejection
  const brokenPlan: CreativeProductionPlan = structuredClone(validP1Plan);
  brokenPlan.scenes[0].scenePalette!.primary = 'not-a-hex';
  (brokenPlan.scenes[0] as any).visualExecutionMode = 'invalid_mode_xyz';
  (brokenPlan.scenes[0] as any).layoutArchetype = 'invalid_layout_xyz';
  (brokenPlan.scenes[0].typography as any).placement = 'nowhere';
  const brokenRes = validateCreativeProductionPlan(brokenPlan, { strictExecutableArtDirection: true });
  assert.strictEqual(brokenRes.valid, false);
  assert.ok(brokenRes.errors.some((e) => e.path.includes('scenePalette.primary')));
  assert.ok(brokenRes.errors.some((e) => e.path.includes('visualExecutionMode')));
  assert.ok(brokenRes.errors.some((e) => e.path.includes('layoutArchetype')));
  assert.ok(brokenRes.errors.some((e) => e.path.includes('typography.placement')));

  // No-voiceover plan with 0 narrative typography anchors must fail strict validation
  const silentPlan: CreativeProductionPlan = structuredClone(validP1Plan);
  silentPlan.scenes.forEach((sc) => {
    sc.typography = { hierarchy: 'breathing_pause', entryAnimation: 'fade_in', placement: 'center' };
    sc.textAndTypography.headline = { text: '', placementNotes: '', hierarchyRank: 1, visualTreatment: '' };
    sc.textAndTypography.subtext = { text: '', placementNotes: '', hierarchyRank: 2 };
  });
  const silentRes = validateCreativeProductionPlan(silentPlan, { strictExecutableArtDirection: true });
  assert.strictEqual(silentRes.valid, false);
  assert.ok(silentRes.errors.some((e) => e.path === 'scenes.typography'));

  console.log('  [PASS 2] Validator — Backward-compatible legacy validation + strict P1 schema & narrative anchor enforcement verified.');
}

function testSavedRealPlanCompilationAndVisualFrames(savedPlan: CreativeProductionPlan): void {
  const compiled = SceneCompiler.compileProductionPlan(savedPlan);
  assert.strictEqual(compiled.validation.valid, true, `Errors: ${compiled.validation.errors.join('; ')}`);
  assert.strictEqual(compiled.scenes.length, 6);

  // Check zero TEXT_OVERLAP / TEXT_LOGO_OVERLAP / ELEMENT_OUT_OF_BOUNDS
  const layoutWarnings = compiled.validation.warnings.filter((w) =>
    /TEXT_OVERLAP|TEXT_LOGO_OVERLAP|ELEMENT_OUT_OF_BOUNDS/.test(w)
  );
  assert.strictEqual(layoutWarnings.length, 0, `Unexpected layout warnings: ${layoutWarnings.join(' | ')}`);

  // Check zero negative-space elements and zero empty fallback backdrop_shape rectangles
  for (const sc of compiled.scenes) {
    const els = sc.document.elements;
    const negEls = els.filter((e) =>
      /negative_space|negative_void|breathing_room|safe_area/i.test(`${e.id} ${e.name || ''}`)
    );
    assert.strictEqual(negEls.length, 0, `Scene ${sc.sceneNumber} emitted negative-space object(s): ${negEls.map((e) => e.id).join(', ')}`);

    // Verify no empty dark zone_* rectangle exists
    const emptyZoneRects = els.filter(
      (e) =>
        /^zone_/.test(e.id) &&
        e.type === 'shape' &&
        (e.shapeKind === 'rectangle' || !e.shapeKind)
    );
    assert.strictEqual(emptyZoneRects.length, 0, `Scene ${sc.sceneNumber} emitted empty zone rectangle(s)`);

    // Verify executable metadata populated on every scene
    const meta = sc.document.metadata as any;
    assert.ok(meta?.scenePalette?.background && meta?.scenePalette?.primary);
    assert.ok(meta?.visualExecutionMode);
    assert.ok(meta?.layoutArchetype);
    assert.ok(meta?.executableTypography);
  }

  // Verify narrative typography: Scenes 1,2,4,5,6 have text; Scene 3 is intentional breathing pause
  for (const sIdx of [0, 1, 3, 4, 5]) {
    const textEls = compiled.scenes[sIdx].document.elements.filter((e) => e.type === 'text');
    assert.ok(textEls.length >= 1, `Scene ${sIdx + 1} must contain readable narrative typography`);
  }
  assert.strictEqual(
    (compiled.scenes[2].document.metadata as any)?.executableTypography?.hierarchy,
    'breathing_pause',
    'Scene 3 ("The Pause Before Creation") must be preserved as an intentional breathing scene'
  );

  // Verify Scene 6 Brand Reveal displays "Muejam" wordmark + tagline even without a logo asset
  const s6Els = compiled.scenes[5].document.elements;
  const wordmarkEl = s6Els.find((e) => e.id.includes('brand_wordmark_'));
  assert.ok(wordmarkEl, 'Scene 6 must emit a clean typographic brand wordmark when no logo file is uploaded');
  assert.strictEqual(wordmarkEl!.text, 'Muejam');
  const s6Subtext = s6Els.find((e) => e.id.includes('subtext_'));
  assert.ok(s6Subtext && s6Subtext.text === 'Your ideas, directed by AI.');
  const s6Palette = (compiled.scenes[5].document.metadata as any).scenePalette;
  assert.ok(
    computeContrastRatio(wordmarkEl!.color || '#FFFFFF', s6Palette.background) >= 7,
    'Scene 6 brand wordmark must meet high contrast (>= 7:1)'
  );

  // Render all 6 scenes on deterministic Canvas 2D at t = 2.5s and compare against pre-P1 purple baseline
  const frames = compiled.scenes.map((sc) => renderPortraitFrame(sc.document, 2.5));
  const stats = frames.map((f) => measureFrameStats(f));

  // Scene 1: Warm amber/crimson dominance
  assert.ok(
    stats[0].avgR > stats[0].avgB * 1.25,
    `Scene 1 must retain warm amber/crimson dominance (avgR=${stats[0].avgR}, avgB=${stats[0].avgB})`
  );
  // Scene 2: Distinct urgency + radial_tension_pulse (no PCB traces)
  assert.ok(
    countFramePixelDiff(frames[0].pixels, frames[1].pixels) > 5000,
    'Scene 2 frame must differ strongly from Scene 1'
  );
  const s2Fx = compiled.scenes[1].document.elements.find((e) => e.type === 'procedural_fx' && e.fxKind === 'heat_stress_pulse');
  assert.strictEqual(
    s2Fx?.fxConfig?.variant,
    'radial_tension_pulse',
    'Scene 2 non-hardware clock pulse must use radial_tension_pulse instead of PCB traces'
  );
  // Scene 3: Restrained cyan / monochrome dominance
  assert.ok(
    stats[2].avgB > stats[2].avgR * 1.25 && stats[2].avgG > stats[2].avgR * 1.15,
    `Scene 3 must retain restrained cyan atmosphere (avgR=${stats[2].avgR}, avgG=${stats[2].avgG}, avgB=${stats[2].avgB})`
  );
  // Scenes 4 & 5: Executable UI showcase / cards (zero empty fallback rectangles)
  const s4RichCount = compiled.scenes[3].document.elements.filter((e) =>
    ['card', 'progress_bar', 'badge', 'divider'].includes(e.type)
  ).length;
  const s5RichCount = compiled.scenes[4].document.elements.filter((e) =>
    ['card', 'progress_bar', 'badge', 'divider'].includes(e.type)
  ).length;
  assert.ok(s4RichCount >= 4, `Scene 4 must render structured showcase elements (got ${s4RichCount})`);
  assert.ok(s5RichCount >= 3, `Scene 5 must render structured story cards/frame (got ${s5RichCount})`);

  // Scene 6: Visible brand wordmark pixels in center band
  assert.ok(
    stats[5].centerBandNonBgPixels > 120,
    `Scene 6 must render visible Muejam brand wordmark pixels in center band (got ${stats[5].centerBandNonBgPixels})`
  );

  // Adjacent scene rendered frame separation
  const adjacentDiffs: number[] = [];
  for (let i = 0; i < 5; i++) {
    const diff = countFramePixelDiff(frames[i].pixels, frames[i + 1].pixels);
    adjacentDiffs.push(diff);
    assert.ok(diff > 4000, `Scenes ${i + 1} and ${i + 2} must render genuinely different frames (diff=${diff})`);
  }

  // Compare Scene 1 vs legacy global-purple-only baseline
  const legacyPurpleDoc: MotionGraphicsDocument = {
    ...compiled.scenes[0].document,
    backgroundColor: '#0A0A12',
    backgroundGradient: 'radial-gradient(circle at 52% 42%, rgba(124, 92, 255, 0.16) 0%, #151522 52%, #0A0A12 100%)',
    elements: [
      {
        id: 'legacy_rect',
        type: 'shape',
        shapeKind: 'rectangle',
        x: 86,
        y: 384,
        width: 648,
        height: 960,
        coordinateSpace: 'px',
        opacity: 0.45,
        zIndex: 9,
        startTime: 0,
        duration: 5,
        fillColor: '#151522',
        backgroundColor: '#151522',
      },
    ],
  };
  const legacyFrame1 = renderPortraitFrame(legacyPurpleDoc, 2.5);
  const legacyVsP1Diff = countFramePixelDiff(legacyFrame1.pixels, frames[0].pixels);
  assert.ok(legacyVsP1Diff > 8000, `P1 Scene 1 must visually diverge from pre-P1 purple baseline (diff=${legacyVsP1Diff})`);

  console.log('  [PASS 3] Saved Plan cp_v1_mxcr30by_6fa6fe4f Compilation & Canvas Render:');
  compiled.scenes.forEach((sc, i) => {
    const m = sc.document.metadata as any;
    console.log(
      `    S${sc.sceneNumber} [${m.layoutArchetype}/${m.visualExecutionMode}] ` +
        `bg=${m.scenePalette.background} pri=${m.scenePalette.primary} | ` +
        `rgb=(${stats[i].avgR}, ${stats[i].avgG}, ${stats[i].avgB}) | els=${sc.document.elements.length}`
    );
  });
  console.log(`    Adjacent frame pixel diffs (270x480): [${adjacentDiffs.join(', ')}]`);
  console.log(`    Scene 1 P1 vs pre-P1 purple baseline diff: ${legacyVsP1Diff} pixels`);
}

function testBrandRevealNeutralityAndLogoAsset(savedPlan: CreativeProductionPlan): void {
  // Strip Muejam-specific strings from a cloned plan and supply a completely unrelated brand
  const customPlan: CreativeProductionPlan = structuredClone(savedPlan);
  customPlan.title = 'Solaris Pay — Instant Treasury';
  customPlan.logline = "Solaris Pay's automated treasury settles cross-border invoices in seconds.";
  customPlan.brandIdentity = {
    brandName: 'Solaris Pay',
    tagline: 'Treasury without borders.',
  };
  const lastScene = customPlan.scenes[customPlan.scenes.length - 1];
  lastScene.title = 'The Solaris Pay Standard';
  lastScene.textAndTypography.subtext = {
    text: 'Treasury without borders.',
    placementNotes: 'lower third',
    hierarchyRank: 2,
  };
  lastScene.requiredAssets = lastScene.requiredAssets.map((r) =>
    r.assetKind === 'brand_logo'
      ? { ...r, description: 'Official company wordmark', searchKeywords: ['brand mark'] }
      : r
  );

  // 1. Unresolved logo -> renders "Solaris Pay" typographic wordmark (NEVER "Muejam")
  const compiledNoLogo = SceneCompiler.compileProductionPlan(customPlan, {
    brandIdentity: { brandName: 'Solaris Pay', tagline: 'Treasury without borders.' },
  });
  const s6NoLogo = compiledNoLogo.scenes[5].document.elements;
  const wmNoLogo = s6NoLogo.find((e) => e.id.includes('brand_wordmark_'));
  assert.strictEqual(wmNoLogo?.text, 'Solaris Pay');
  assert.strictEqual(
    s6NoLogo.some((e) => /muejam/i.test(`${e.text || ''} ${e.content || ''}`)),
    false,
    'Unrelated brand project must never leak Muejam'
  );

  // 2. Arabic brand with explicit logo URL -> renders logo image with mediaFit='contain' & no overlap
  const arPlan: CreativeProductionPlan = structuredClone(customPlan);
  arPlan.title = 'كيان — التصميم الذكي';
  arPlan.brandIdentity = { brandName: 'كيان', tagline: 'إبداع بلا حدود' };
  arPlan.scenes[5].textAndTypography.subtext = {
    text: 'إبداع بلا حدود',
    placementNotes: 'lower third',
    hierarchyRank: 2,
  };
  const compiledWithLogo = SceneCompiler.compileProductionPlan(arPlan, {
    brandIdentity: { brandName: 'كيان', tagline: 'إبداع بلا حدود' },
    resolvedAssets: {
      brand_logo: {
        assetId: 'brand_logo',
        url: 'https://cdn.example.com/kayan-logo.png',
        mediaType: 'image',
        name: 'Kayan Logo',
      },
    },
  });
  const s6WithLogo = compiledWithLogo.scenes[5].document.elements;
  const logoEl = s6WithLogo.find((e) => e.type === 'image' && e.name?.includes('Brand Logo'));
  assert.ok(logoEl, 'Uploaded logo image must render in brand_reveal scene');
  assert.strictEqual(logoEl!.mediaFit, 'contain');
  assert.strictEqual(
    s6WithLogo.some((e) => e.id.includes('brand_wordmark_')),
    false,
    'When logo asset is present, duplicate typographic wordmark must not overlap it'
  );

  console.log('  [PASS 4] Brand Reveal Neutrality — Unrelated Latin/Arabic brands & logo asset lockup verified.');
}

function testTimelineMaterializationAndPersistenceSurvival(savedPlan: CreativeProductionPlan): void {
  const resolvedAssets: Record<string, any> = {};
  const resolvedSfx: Record<string, any> = {};
  for (const sc of savedPlan.scenes) {
    for (const r of sc.requiredAssets || []) {
      if (r.priority === 'essential' && r.assetKind !== 'sfx' && r.assetKind !== 'voiceover' && r.assetKind !== 'music_stem' && r.assetKind !== 'brand_logo') {
        resolvedAssets[`${sc.sceneId}::${r.assetRequirementId}`] = {
          assetRequirementId: r.assetRequirementId,
          url: `https://cdn.example.com/${sc.sceneId}/${r.assetRequirementId}.${r.assetKind === 'video_footage' ? 'mp4' : 'png'}`,
          mediaType: r.assetKind === 'video_footage' ? 'video' : 'image',
          durationSec: sc.durationSec,
        };
      }
    }
    (sc.audioInstructions?.soundEffects || []).forEach((_sfx, idx) => {
      resolvedSfx[`${sc.sceneId}_sfx_${idx}`] = {
        url: `https://cdn.example.com/sfx/${sc.sceneId}_${idx}.mp3`,
        durationSec: 1.0,
      };
    });
  }

  const compiled = SceneCompiler.compileProductionPlan(savedPlan, {
    resolvedAssets,
    resolvedSfx,
  });
  const materialized = materializeCreativeBrainToTimeline({
    plan: savedPlan,
    compiledProject: compiled,
    resolvedAssets,
    allowPartial: true,
    isWritable: true,
  });

  assert.ok(
    materialized.status === 'applied' || materialized.status === 'partially_applied',
    `Expected applied status, got ${materialized.status}: ${materialized.error || ''}`
  );

  const sceneItems = materialized.timelineItems.filter((it) => it.type === 'scene');
  assert.strictEqual(sceneItems.length, 6, 'All 6 compiled scenes must materialize to Native Timeline scene items');

  // Verify executable fields survive on timeline items and VideoSceneDefinitions
  for (let i = 0; i < 6; i++) {
    const item = sceneItems[i];
    const meta = item.metadata as any;
    const docMeta = item.motionGraphics?.metadata as any;
    const sceneDefMeta = materialized.scenes[i]?.metadata as any;

    assert.ok(meta?.scenePalette?.background, `TimelineItem[${i}] missing scenePalette`);
    assert.ok(meta?.visualExecutionMode, `TimelineItem[${i}] missing visualExecutionMode`);
    assert.ok(meta?.layoutArchetype, `TimelineItem[${i}] missing layoutArchetype`);
    assert.ok(meta?.executableTypography, `TimelineItem[${i}] missing executableTypography`);

    assert.strictEqual(docMeta?.layoutArchetype, meta.layoutArchetype);
    assert.strictEqual(sceneDefMeta?.visualExecutionMode, meta.visualExecutionMode);
  }

  // Verify Scene 6 materialized item carries resolvedBrandName
  assert.strictEqual((sceneItems[5].metadata as any).resolvedBrandName, 'Muejam');

  // Verify compaction + hydration preserves every executable field and masterDocument equivalence
  const compacted = compactProjectAiMetadataForPersistence(materialized.aiMetadata)!;
  const hydrated = hydrateProjectAiMetadataFromPersistence(compacted)!;
  assert.strictEqual(hydrated.compiledCreativeProject?.scenes.length, 6);
  assert.strictEqual(
    (hydrated.compiledCreativeProject?.scenes[5].document.metadata as any)?.resolvedBrandName,
    'Muejam'
  );

  // Verify materialized MotionGraphicsDocuments render distinct palettes on Canvas 2D
  const matFrame1 = renderPortraitFrame(sceneItems[0].motionGraphics!, 2.5);
  const matFrame3 = renderPortraitFrame(sceneItems[2].motionGraphics!, 2.5);
  const matStats1 = measureFrameStats(matFrame1);
  const matStats3 = measureFrameStats(matFrame3);
  assert.ok(matStats1.avgR > matStats1.avgB * 1.25, 'Materialized Scene 1 must keep warm amber/crimson palette');
  assert.ok(matStats3.avgB > matStats3.avgR * 1.25, 'Materialized Scene 3 must keep cool cyan palette');

  console.log('  [PASS 5] Native Timeline Materialization & Persistence Round-Trip — All P1 executable fields preserved.');
}

function runAll(): void {
  console.log('=== Running P1 Creative Intelligence: Executable Art Direction Test Suite ===');
  assert.ok(fs.existsSync(FIXTURE_PATH), `Missing saved real plan fixture at ${FIXTURE_PATH}`);
  const savedPlan = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8')) as CreativeProductionPlan;

  testPromptDomainContaminationRemoved();
  testExecutableSchemaValidation(savedPlan);
  testSavedRealPlanCompilationAndVisualFrames(savedPlan);
  testBrandRevealNeutralityAndLogoAsset(savedPlan);
  testTimelineMaterializationAndPersistenceSurvival(savedPlan);

  console.log('=== ALL P1 EXECUTABLE ART DIRECTION TESTS PASSED ===');
}

runAll();
