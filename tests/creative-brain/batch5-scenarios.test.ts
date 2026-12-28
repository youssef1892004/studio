import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { auditCompiledAudioComposition } from '@/lib/audio/AudioExportQualityGate';
import { applySoftLimiter, AudioPipeline } from '@/lib/composition/audio-pipeline';
import { validateCompiledComposition } from '@/lib/creative-brain/compiler/CompositionValidator';
import { detectLeakedMetadataCopy } from '@/lib/creative-brain/compiler/copy-sanitizer';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type { ResolvedExternalAsset } from '@/lib/creative-brain/compiler/types';
import { materializeCreativeBrainToTimeline } from '@/lib/creative-brain/timeline-materializer';
import type { CreativeProductionPlan, CreativeScenePlan } from '@/lib/creative-brain/types';
import { normalizeCreativeBrainPlan } from '@/lib/creative-plan-contract';
import { DeterministicMotionGraphicsCanvasRenderer } from '@/lib/motion-graphics/canvas-renderer';
import { compactCompiledCreativeProjectForPersistence } from '@/lib/persistence/creative-metadata-compactor';
import { computeContactSheetCellSize, choosePostRenderSampleTimes } from '@/lib/post-render-frame-sampler';
import {
  applyApprovedTextRepair,
  buildApprovedTextRepairProposal,
  executeAtomicRepairAttempt,
  MAX_POST_RENDER_REPAIR_ATTEMPTS,
  type PostRenderFinding,
  type PostRenderFindingCategory,
} from '@/lib/post-render-quality';
import type { TimelineItem } from '@/lib/types';
import type { MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import { CreativeAssetIntelligenceService } from '@/server/ai/creative-brain/CreativeAssetIntelligenceService';
import { PostRenderVisualReviewer } from '@/server/ai/creative-brain/PostRenderVisualReviewer';
import { TargetedSceneCorrector } from '@/server/ai/creative-brain/TargetedSceneCorrector';
import { SoftwareCanvas2DContext } from '../motion-graphics/software-canvas-2d';

const FIXTURE_PATH = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');
const OUT_DIR =
  process.env.BATCH5_OUT_DIR || path.join(os.tmpdir(), 'muejam-batch5-scenarios');

function loadFixture(): CreativeProductionPlan {
  return JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
}

function encodeRgbaPng(width: number, height: number, rgba: Uint8ClampedArray): Buffer {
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
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, rowOff + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderContactSheetArtifact(
  filename: string,
  doc: MotionGraphicsDocument,
  times: number[]
): { nonBlackCounts: number[]; pngPath: string } {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const cell = computeContactSheetCellSize(doc.width, doc.height, 360, 0);
  const w = cell.imageWidth;
  const h = cell.imageHeight;
  const sheetW = w * times.length;
  const sheetRgba = new Uint8ClampedArray(sheetW * h * 4);
  const nonBlackCounts: number[] = [];

  for (let idx = 0; idx < times.length; idx++) {
    const ctx = new SoftwareCanvas2DContext(w, h);
    DeterministicMotionGraphicsCanvasRenderer.renderScene(
      ctx as unknown as CanvasRenderingContext2D,
      doc,
      times[idx],
      w,
      h
    );
    let lit = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const srcP = (y * w + x) * 4;
        const dstP = (y * sheetW + (idx * w + x)) * 4;
        const r = ctx.pixels[srcP];
        const g = ctx.pixels[srcP + 1];
        const b = ctx.pixels[srcP + 2];
        const a = ctx.pixels[srcP + 3];
        sheetRgba[dstP] = r;
        sheetRgba[dstP + 1] = g;
        sheetRgba[dstP + 2] = b;
        sheetRgba[dstP + 3] = a;
        if (r + g + b > 24) lit += 1;
      }
    }
    nonBlackCounts.push(lit);
  }

  const pngPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(pngPath, encodeRgbaPng(sheetW, h, sheetRgba));
  return { nonBlackCounts, pngPath };
}

function buildScenarioPlan(
  kind: 'saas_ad' | 'arabic_creator' | 'brand_story' | 'user_footage',
  aspectRatio: '9:16' | '16:9'
): CreativeProductionPlan {
  const base = loadFixture();
  const plan = structuredClone(base);
  plan.aspectRatio = aspectRatio;
  plan.resolution =
    aspectRatio === '16:9' ? { width: 1920, height: 1080, fps: 30 } : { width: 1080, height: 1920, fps: 30 };

  if (kind === 'saas_ad') {
    plan.planId = `cp_b5_saas_${aspectRatio.replace(':', 'x')}`;
    plan.language = 'en';
    plan.textDirection = 'ltr';
    plan.platform = aspectRatio === '9:16' ? 'tiktok' : 'youtube';
    plan.title = 'CloudPulse Latency Guard';
    plan.logline = 'Catch p99 latency spikes across every microservice in real time.';
    plan.brandIdentity = {
      brandName: 'CloudPulse',
      tagline: 'Every millisecond, visible.',
      primaryColor: '#0EA5E9',
      accentColor: '#10B981',
    };
    plan.scenes = plan.scenes.slice(0, 4).map((sc, idx) => {
      const next = structuredClone(sc);
      next.sceneNumber = idx + 1;
      next.sceneId = `saas_s${idx + 1}`;
      next.durationSec = idx === 3 ? 2.8 : 4.2;
      const setSceneTypo = (headline: string, supportingCopy: string, highlightWords: string[]) => {
        next.typography = {
          hierarchy: next.typography?.hierarchy || 'hero_headline',
          entryAnimation: next.typography?.entryAnimation || 'slide_in_up',
          placement: next.typography?.placement || 'center',
          headline,
          supportingCopy,
          highlightWords,
        };
      };
      if (idx === 0) {
        next.narrativeRole = 'hook';
        next.visualExecutionMode = 'typographic_hero';
        next.layoutArchetype = 'centered_hero';
        setSceneTypo(
          'Stop Chasing Ghost Alerts',
          'Pinpoint p99 spikes before customers feel them.',
          ['Ghost Alerts']
        );
        if (next.textAndTypography?.headline) {
          next.textAndTypography.headline.text = 'Stop Chasing Ghost Alerts';
          next.textAndTypography.headline.emphasisWords = ['Ghost Alerts'];
        }
      } else if (idx === 1) {
        next.narrativeRole = 'demo';
        next.visualExecutionMode = 'editorial_ui_showcase';
        next.layoutArchetype = 'product_showcase';
        if (next.artDirection) next.artDirection.compositionRole = 'product_showcase';
        setSceneTypo(
          'Live Trace Waterfall',
          'Inspect slowest spans across 40+ services.',
          ['Waterfall']
        );
        if (next.textAndTypography?.headline) {
          next.textAndTypography.headline.text = 'Live Trace Waterfall';
          next.textAndTypography.headline.emphasisWords = ['Waterfall'];
        }
        next.requiredAssets = [
          {
            assetRequirementId: `req_saas_ui_${idx + 1}`,
            assetKind: 'ui_screen',
            role: 'hero_subject',
            description: 'CloudPulse telemetry dashboard UI screen showing latency waterfall',
            visualStyleNotes: 'dark telemetry UI dashboard',
            searchKeywords: ['dashboard', 'telemetry ui'],
            priority: 'essential',
          },
        ];
      } else if (idx === 2) {
        next.narrativeRole = 'proof';
        next.visualExecutionMode = 'data_story_cards';
        next.layoutArchetype = 'layered_glass_cards';
        setSceneTypo(
          '42% Faster Triage',
          'Median MTTR dropped from 38 minutes to 6.',
          ['42%']
        );
        if (next.textAndTypography?.headline) {
          next.textAndTypography.headline.text = '42% Faster Triage';
          next.textAndTypography.headline.emphasisWords = ['42%'];
        }
      } else {
        next.narrativeRole = 'cta';
        next.visualExecutionMode = 'brand_lockup_reveal';
        next.layoutArchetype = 'brand_lockup';
        setSceneTypo(
          'Deploy in 60 Seconds',
          'Start your free telemetry workspace today.',
          ['60 Seconds']
        );
        if (next.textAndTypography?.headline) {
          next.textAndTypography.headline.text = 'Deploy in 60 Seconds';
          next.textAndTypography.headline.emphasisWords = ['60 Seconds'];
        }
      }
      return next;
    });
  } else if (kind === 'arabic_creator') {
    plan.planId = `cp_b5_arabic_${aspectRatio.replace(':', 'x')}`;
    plan.language = 'ar';
    plan.textDirection = 'rtl';
    plan.platform = aspectRatio === '9:16' ? 'instagram_reels' : 'youtube';
    plan.title = 'إطلاق Muejam V3';
    plan.logline = 'حول أفكارك إلى إعلانات عربية سينمائية خلال 380ms.';
    plan.brandIdentity = {
      brandName: 'معجم',
      tagline: 'إخراج ذكي بسرعة فائقة',
      primaryColor: '#0EA5E9',
      accentColor: '#F59E0B',
    };
    const arScenes: CreativeScenePlan[] = plan.scenes.slice(0, 3).map((sc, idx) => {
      const next = structuredClone(sc);
      next.sceneNumber = idx + 1;
      next.sceneId = `ar_s${idx + 1}`;
      next.durationSec = idx === 2 ? 2.5 : 4.0;
      const hl =
        idx === 0
          ? 'إخراج ذكي مع Muejam V3'
          : idx === 1
            ? 'سرعة ريندر 380ms بدقة كاملة'
            : 'ابدأ مشروعك العربي الآن';
      const sub =
        idx === 0
          ? 'تحكم كامل بالمشاهد والنصوص العربية في التايملاين'
          : idx === 1
            ? 'تحريك احترافي للنصوص العربية واللاتينية معاً'
            : 'صمم ونفذ إعلانك الأول في دقائق';
      next.visualExecutionMode = idx === 2 ? 'brand_lockup_reveal' : idx === 1 ? 'data_story_cards' : 'typographic_hero';
      next.layoutArchetype = idx === 2 ? 'brand_lockup' : idx === 1 ? 'layered_glass_cards' : 'centered_hero';
      const hlWords = idx === 0 ? ['Muejam V3'] : idx === 1 ? ['380ms'] : ['الآن'];
      next.typography = {
        hierarchy: next.typography?.hierarchy || 'hero_headline',
        entryAnimation: next.typography?.entryAnimation || 'slide_in_up',
        placement: next.typography?.placement || 'center',
        headline: hl,
        supportingCopy: sub,
        highlightWords: hlWords,
      };
      if (next.textAndTypography?.headline) {
        next.textAndTypography.headline.text = hl;
        next.textAndTypography.headline.emphasisWords = hlWords;
      }
      next.requiredAssets = [
        {
          assetRequirementId: `req_ar_prim_${idx + 1}`,
          assetKind: 'motion_graphic_primitive',
          role: 'overlay',
          description: 'Clean typographic motion backdrop glow',
          visualStyleNotes: 'minimal studio glow',
          searchKeywords: ['minimal'],
          priority: 'optional',
        },
      ];
      return next;
    });
    plan.scenes = arScenes;
  } else if (kind === 'brand_story') {
    plan.planId = `cp_b5_story_${aspectRatio.replace(':', 'x')}`;
    plan.language = 'en';
    plan.textDirection = 'ltr';
    plan.platform = aspectRatio === '9:16' ? 'tiktok' : 'youtube';
    plan.title = 'Qamar Heritage Roastery';
    plan.logline = 'Small-batch highland beans roasted by hand at dawn.';
    plan.brandIdentity = {
      brandName: 'Qamar Roastery',
      tagline: 'Roasted at first light.',
      primaryColor: '#D97706',
      accentColor: '#10B981',
    };
    plan.scenes = plan.scenes.slice(0, 3).map((sc, idx) => {
      const next = structuredClone(sc);
      next.sceneNumber = idx + 1;
      next.sceneId = `story_s${idx + 1}`;
      next.durationSec = idx === 2 ? 2.4 : 4.3;
      const hl =
        idx === 0 ? 'Hand-Picked at Dawn' : idx === 1 ? 'Slow Copper Drum Roast' : 'Taste the Morning Harvest';
      const sub =
        idx === 0
          ? 'High-altitude cherries sorted at first light.'
          : idx === 1
            ? 'Caramelized sweetness locked without bitterness.'
            : 'Delivered fresh from roastery to cup.';
      next.visualExecutionMode = idx === 2 ? 'brand_lockup_reveal' : 'typographic_hero';
      next.layoutArchetype = idx === 2 ? 'brand_lockup' : idx === 1 ? 'split_editorial' : 'centered_hero';
      const hlWords = idx === 0 ? ['Dawn'] : idx === 1 ? ['Copper Drum'] : ['Morning Harvest'];
      next.typography = {
        hierarchy: next.typography?.hierarchy || 'hero_headline',
        entryAnimation: next.typography?.entryAnimation || 'slide_in_up',
        placement: next.typography?.placement || 'center',
        headline: hl,
        supportingCopy: sub,
        highlightWords: hlWords,
      };
      if (next.textAndTypography?.headline) {
        next.textAndTypography.headline.text = hl;
        next.textAndTypography.headline.emphasisWords = hlWords;
      }
      next.requiredAssets = [
        {
          assetRequirementId: `req_story_prim_${idx + 1}`,
          assetKind: 'motion_graphic_primitive',
          role: 'overlay',
          description: 'Warm brand color ambient glow primitive',
          visualStyleNotes: 'warm minimalist',
          searchKeywords: ['warm'],
          priority: 'optional',
        },
      ];
      return next;
    });
  } else {
    // User footage editing
    plan.planId = `cp_b5_footage_${aspectRatio.replace(':', 'x')}`;
    plan.language = 'en';
    plan.textDirection = 'ltr';
    plan.platform = aspectRatio === '9:16' ? 'tiktok' : 'youtube';
    plan.title = 'Atlas Leather Craft';
    plan.logline = 'Raw workshop footage transformed with crisp kinetic titles.';
    plan.brandIdentity = {
      brandName: 'Atlas Craft',
      tagline: 'Stitched to last decades.',
      primaryColor: '#F59E0B',
      accentColor: '#38BDF8',
    };
    plan.scenes = plan.scenes.slice(0, 3).map((sc, idx) => {
      const next = structuredClone(sc);
      next.sceneNumber = idx + 1;
      next.sceneId = `foot_s${idx + 1}`;
      next.durationSec = idx === 2 ? 2.6 : 4.0;
      const hl =
        idx === 0 ? 'Full-Grain Saddle Stitch' : idx === 1 ? 'Burnished Edge Finish' : 'Built by Hand in Cairo';
      const sub =
        idx === 0
          ? 'Waxed linen thread pulled tight by hand.'
          : idx === 1
            ? 'Beeswax sealed for a mirror-smooth bevel.'
            : 'Explore numbered workshop editions.';
      next.visualExecutionMode = idx === 2 ? 'brand_lockup_reveal' : 'stock_footage_broll';
      next.layoutArchetype = idx === 2 ? 'brand_lockup' : idx === 0 ? 'centered_hero' : 'split_editorial';
      if (next.artDirection) next.artDirection.compositionRole = idx === 2 ? 'brand_reveal' : idx === 0 ? 'hero_plate' : 'split_editorial';
      const hlWords = idx === 0 ? ['Saddle Stitch'] : idx === 1 ? ['Mirror-Smooth'] : ['Cairo'];
      next.typography = {
        hierarchy: next.typography?.hierarchy || 'hero_headline',
        entryAnimation: next.typography?.entryAnimation || 'slide_in_up',
        placement: next.typography?.placement || 'center',
        headline: hl,
        supportingCopy: sub,
        highlightWords: hlWords,
      };
      if (next.textAndTypography?.headline) {
        next.textAndTypography.headline.text = hl;
        next.textAndTypography.headline.emphasisWords = hlWords;
      }
      next.requiredAssets =
        idx === 0
          ? [
              {
                assetRequirementId: 'req_user_footage_1',
                assetKind: 'video_footage',
                role: 'background',
                description: 'Artisan stitching saddle leather strip in studio footage',
                visualStyleNotes: 'natural workshop daylight',
                searchKeywords: ['artisan', 'leather', 'stitch', 'footage'],
                // Intentionally omitted matchedUserAssetId to test Pass 1 auto-grounding!
                priority: 'essential',
              },
            ]
          : [
              {
                assetRequirementId: `req_foot_prim_${idx + 1}`,
                assetKind: 'motion_graphic_primitive',
                role: 'overlay',
                description: 'Minimal kinetic typography primitive overlay',
                visualStyleNotes: 'clean editorial',
                searchKeywords: ['minimal'],
                priority: 'optional',
              },
            ];
      if (idx === 0) {
        next.layoutDecisions = {
          ...(next.layoutDecisions || {
            compositionApproach: 'full bleed',
            focalPoint: 'center',
            visualHierarchy: ['video', 'headline'],
            whitespaceStrategy: 'negative space',
            spatialZones: [],
          }),
          spatialZones: [
            {
              zoneId: 'footage_bg_stage',
              role: 'hero_subject_backdrop',
              boundsPercent: { x: 0, y: 0, width: 100, height: 100 },
              contentDescription: 'Artisan leather stitch studio footage background',
              layerDepth: 'background',
            },
            {
              zoneId: 'headline_overlay',
              role: 'headline_typography',
              boundsPercent: { x: 8, y: 12, width: 84, height: 22 },
              contentDescription: 'Kinetic title overlay',
              layerDepth: 'overlay',
            },
          ],
        };
      }
      return next;
    });
  }

  if (plan.storyboard) {
    plan.storyboard.sceneCount = plan.scenes.length;
  }
  let cursor = 0;
  for (let i = 0; i < plan.scenes.length; i++) {
    plan.scenes[i].sceneNumber = i + 1;
    plan.scenes[i].startTimeSec = Number(cursor.toFixed(2));
    cursor += plan.scenes[i].durationSec;
    plan.scenes[i].endTimeSec = Number(cursor.toFixed(2));
  }
  plan.totalDurationSec = Number(cursor.toFixed(2));
  plan.requestedDurationSec = plan.totalDurationSec;
  return plan;
}

// ---------------------------------------------------------------------------
// 1. 4 Creative Quality Scenarios in BOTH 9:16 and 16:9 (8 Complete Runs)
// ---------------------------------------------------------------------------
async function testFourScenariosBothAspects(): Promise<void> {
  const aspects: Array<'9:16' | '16:9'> = ['9:16', '16:9'];
  let totalRuns = 0;

  for (const aspect of aspects) {
    // 1) SaaS Product Ad (auto-grounded screenshot -> browser_window / mobile_phone)
    {
      const saasPlan = buildScenarioPlan('saas_ad', aspect);
      const screenshotAsset: ResolvedExternalAsset = {
        assetRequirementId: 'user_ui_shot_1',
        url: 'https://assets.mock.local/saas/cloudpulse-waterfall-ui.png',
        proxyUrl: '/api/asset-proxy?url=https%3A%2F%2Fassets.mock.local%2Fsaas%2Fcloudpulse-waterfall-ui.png',
        mediaType: 'image',
        layerRole: 'replace_zone',
        name: 'CloudPulse ui_screenshot',
        title: 'Live Trace Waterfall Dashboard Screen',
      };
      const saasRes = await CreativeAssetIntelligenceService.resolveAndCompilePlan(saasPlan, {
        includeBackgroundMusic: false,
        includeSfx: false,
        generateVoiceover: false,
        includeStockMedia: false,
        includeGeneratedVisuals: false,
        disableS3Persistence: true,
        existingResolvedAssets: { user_ui_shot_1: screenshotAsset },
        providers: { stockProvider: null, imageProvider: null, visionProvider: null },
      });
      const val = validateCompiledComposition(saasRes.compiledProject, saasPlan);
      assert.ok(
        !val.errors.some((i) => i.code === 'WEAK_DARK_OPENING' || i.code === 'TEXT_METADATA_LEAK'),
        `SaaS ${aspect} failed opening/leak check: ${JSON.stringify(val.errors)}`
      );
      const uiDecision = saasRes.resolutionReport.visualDecisions.find((d) => d.sceneId === 'saas_s2');
      assert.strictEqual(uiDecision?.decision, 'existing_user_asset', `SaaS ${aspect} must auto-bind UI screenshot`);

      const demoElements = saasRes.compiledProject.scenes[1].document.elements;
      assert.ok(
        aspect === '16:9'
          ? demoElements.some((el) => el.id.includes('exec_browser_window_')) &&
              demoElements.some((el) => el.id.includes('exec_product_media_'))
          : demoElements.some((el) => el.id.includes('exec_phone_notch_')) &&
              demoElements.some((el) => el.id.includes('exec_product_media_')),
        `SaaS ${aspect} should wrap UI screenshot in aspect-appropriate device mockup`
      );
      const sheet = renderContactSheetArtifact(
        `b5_saas_${aspect.replace(':', 'x')}.png`,
        saasRes.compiledProject.masterDocument,
        [0.04, 2.0, 5.5, 9.0, 13.5]
      );
      assert.ok(sheet.nonBlackCounts.every((n) => n > 500), `SaaS ${aspect} rendered blank/black frame`);
      totalRuns += 1;
    }

    // 2) Arabic Content Creator Ad (RTL, letterSpacing=0, bidi pills, zero leaks)
    {
      const arPlan = buildScenarioPlan('arabic_creator', aspect);
      const compiled = SceneCompiler.compileProductionPlan(arPlan);
      const val = validateCompiledComposition(compiled, arPlan);
      assert.ok(
        !val.errors.some((i) => i.code === 'TEXT_METADATA_LEAK' || i.code === 'WEAK_DARK_OPENING'),
        `Arabic ${aspect} failed validator: ${JSON.stringify(val.errors)}`
      );
      const textEls = compiled.masterDocument.elements.filter(
        (el) => el.type === 'text' && /[\u0600-\u06FF]/.test(el.text || el.content || '')
      );
      assert.ok(textEls.length >= 2, `Arabic ${aspect} expected Arabic text elements`);
      for (const el of textEls) {
        assert.strictEqual(el.direction, 'rtl', `Arabic element ${el.id} must have direction='rtl'`);
        assert.ok(!el.letterSpacing || el.letterSpacing === 0, `Arabic element ${el.id} must keep letterSpacing=0`);
        const leak = detectLeakedMetadataCopy(el.text || el.content || '', { language: 'ar', direction: 'rtl' });
        assert.strictEqual(leak.leaked, false, `Arabic element leaked metadata: ${JSON.stringify(leak)}`);
      }
      const sheet = renderContactSheetArtifact(
        `b5_arabic_${aspect.replace(':', 'x')}.png`,
        compiled.masterDocument,
        [0.04, 2.0, 5.8, 9.2]
      );
      assert.ok(sheet.nonBlackCounts.every((n) => n > 500), `Arabic ${aspect} rendered blank/black frame`);
      totalRuns += 1;
    }

    // 3) Pure Brand Storytelling (procedural HSL palette progression, no UI screenshot needed)
    {
      const storyPlan = buildScenarioPlan('brand_story', aspect);
      const compiled = SceneCompiler.compileProductionPlan(storyPlan);
      const val = validateCompiledComposition(compiled, storyPlan);
      assert.ok(
        !val.errors.some((i) => i.code === 'TEXT_METADATA_LEAK' || i.code === 'WEAK_DARK_OPENING'),
        `Brand Story ${aspect} failed validator: ${JSON.stringify(val.errors)}`
      );
      const bgColors = compiled.scenes.map((s) => s.document.backgroundColor);
      assert.ok(bgColors.length === 3 && new Set(bgColors).size >= 2, `Brand Story ${aspect} should progress backdrop colors across scenes`);
      const sheet = renderContactSheetArtifact(
        `b5_story_${aspect.replace(':', 'x')}.png`,
        compiled.masterDocument,
        [0.04, 2.2, 6.2, 9.6]
      );
      assert.ok(sheet.nonBlackCounts.every((n) => n > 500), `Brand Story ${aspect} rendered blank/black frame`);
      totalRuns += 1;
    }

    // 4) User-Footage Video Editing (Pass 1 auto-bound footage + kinetic overlays + Native Timeline edit/undo/compact)
    {
      const footPlan = buildScenarioPlan('user_footage', aspect);
      const userFootage: ResolvedExternalAsset = {
        assetRequirementId: 'user_main_footage_1',
        url: 'https://assets.mock.local/user/artisan-leather-footage.mp4',
        proxyUrl: '/api/asset-proxy?url=https%3A%2F%2Fassets.mock.local%2Fuser%2Fartisan-leather-footage.mp4',
        mediaType: 'video',
        layerRole: 'replace_zone',
        durationSec: 8,
        name: 'main_footage Workshop Clip',
        title: 'Artisan stitching leather in studio',
      };
      const footRes = await CreativeAssetIntelligenceService.resolveAndCompilePlan(footPlan, {
        includeBackgroundMusic: false,
        includeSfx: false,
        generateVoiceover: false,
        includeStockMedia: false,
        includeGeneratedVisuals: false,
        disableS3Persistence: true,
        existingResolvedAssets: { user_main_footage_1: userFootage },
        providers: { stockProvider: null, imageProvider: null, visionProvider: null },
      });
      const footDecision = footRes.resolutionReport.visualDecisions.find((d) => d.sceneId === 'foot_s1');
      assert.strictEqual(footDecision?.decision, 'existing_user_asset', `User Footage ${aspect} must auto-bind video clip`);

      const mat = materializeCreativeBrainToTimeline({
        plan: footPlan,
        compiledProject: footRes.compiledProject,
        existingItems: [],
        existingLayers: [],
        insertionMode: 'replace',
        confirmReplaceExisting: true,
        allowPartial: true,
      });
      assert.ok(
        mat.status === 'applied' || mat.status === 'partially_applied',
        `Materializer blocked: status=${mat.status} planValid=${mat.readiness?.planValid} compiledValid=${mat.readiness?.compiledValid} err=${JSON.stringify(
          require('@/lib/creative-brain/validator').validateCreativeProductionPlan(footPlan).errors
        )}`
      );
      const hasUserVideo =
        mat.timelineItems.some(
          (it) =>
            it.type === 'video' &&
            String(it.content || it.url || '').includes('artisan-leather-footage.mp4')
        ) ||
        mat.timelineItems.some(
          (it) =>
            it.type === 'scene' &&
            (it.motionGraphics?.elements || []).some(
              (el) =>
                el.type === 'video' &&
                String(el.src || el.mediaUrl || '').includes('artisan-leather-footage.mp4')
            )
        );
      assert.ok(
        hasUserVideo,
        `User Footage ${aspect} missing video clip. elements=${JSON.stringify(
          footRes.compiledProject.scenes[0].document.elements.map((e) => ({ id: e.id, type: e.type, src: e.src }))
        )} items=${JSON.stringify(
          mat.timelineItems.map((it) => ({ id: it.id, type: it.type, content: it.content, url: it.url }))
        )} skipped=${JSON.stringify(mat.skippedScenes)}`
      );
      assert.ok(
        mat.timelineItems.some((it) => it.type === 'scene' && (it.motionGraphics?.elements?.length || 0) > 0),
        `User Footage ${aspect} must keep editable MotionGraphics scene overlay`
      );
      const compact = compactCompiledCreativeProjectForPersistence(footRes.compiledProject, footPlan);
      assert.ok(compact && compact.scenes.length === footRes.compiledProject.scenes.length, 'Compactor must stay healthy on user-footage plan');

      const sheet = renderContactSheetArtifact(
        `b5_footage_${aspect.replace(':', 'x')}.png`,
        footRes.compiledProject.masterDocument,
        [0.04, 2.0, 5.5, 9.2]
      );
      assert.ok(sheet.nonBlackCounts.every((n) => n > 500), `User Footage ${aspect} rendered blank/black frame`);
      totalRuns += 1;
    }
  }

  assert.strictEqual(totalRuns, 8, 'Expected all 8 scenario runs (4 scenarios x 2 aspects)');
  console.log(`  [PASS 1] 8/8 Creative Quality Runs (4 scenarios x 9:16 & 16:9) compiled, validated & rendered contact sheets to ${OUT_DIR}`);
}

// ---------------------------------------------------------------------------
// 2. Post-Render 10-Category Critic, Portrait Aspect Sheet, Scene Repair & Atomic Rollback
// ---------------------------------------------------------------------------
async function testPostRenderCriticAndAtomicRollback(): Promise<void> {
  // 2a. Aspect-ratio preservation on contact sheets (no 3.16x portrait distortion)
  const cell916 = computeContactSheetCellSize(1080, 1920);
  assert.strictEqual(cell916.imageWidth, 288);
  assert.strictEqual(cell916.imageHeight, 512);
  assert.ok(Math.abs(cell916.aspectRatio - 9 / 16) < 0.002, `Expected 9:16 aspect ratio preserved, got ${cell916.aspectRatio}`);

  const cell169 = computeContactSheetCellSize(1920, 1080);
  assert.strictEqual(cell169.imageWidth, 512);
  assert.strictEqual(cell169.imageHeight, 288);

  // 2b. Verify all 10 defect categories surface with required metadata via PostRenderVisualReviewer
  const plan = buildScenarioPlan('saas_ad', '9:16');
  for (const sc of plan.scenes) {
    for (const req of sc.requiredAssets || []) {
      req.priority = 'optional';
    }
  }
  plan.scenes[3].durationSec = 10.0; // Deliberately excessive closing scene for TikTok (16s plan)
  plan.scenes[3].endTimeSec = Number((plan.scenes[3].startTimeSec + 10.0).toFixed(2));
  plan.totalDurationSec = plan.scenes[3].endTimeSec;
  plan.requestedDurationSec = plan.totalDurationSec;
  const compiled = SceneCompiler.compileProductionPlan(plan, { requestedDurationSec: plan.totalDurationSec });
  const mat = materializeCreativeBrainToTimeline({
    plan,
    compiledProject: compiled,
    existingItems: [],
    existingLayers: [],
    insertionMode: 'replace',
    confirmReplaceExisting: true,
    allowPartial: true,
  });
  assert.ok(
    mat.status === 'applied' || mat.status === 'partially_applied',
    `Materializer blocked in critic test: status=${mat.status} error=${mat.error} reason=${mat.readiness?.disableReasonEn}`
  );
  const { contract } = normalizeCreativeBrainPlan(plan, compiled, { appliedTimelineItems: mat.timelineItems });

  // Inject a leaked metadata text element on scene 2 for deterministic leak coverage
  const leakedItems = structuredClone(mat.timelineItems);
  const s2SceneItem = leakedItems.find((i) => i.type === 'scene' && i.sceneId === 'saas_s2');
  assert.ok(s2SceneItem && s2SceneItem.motionGraphics, 'Expected s2 scene item');
  s2SceneItem.motionGraphics!.elements.push({
    id: 'leak_badge_1',
    type: 'badge',
    name: 'Leak Badge',
    x: 80,
    y: 120,
    width: 300,
    height: 48,
    startTime: 0,
    duration: 2,
    text: 'Beat 01',
    content: 'Beat 01',
    fontSize: 22,
  });

  const samplePoints = choosePostRenderSampleTimes(compiled.totalDurationSec, contract, { maxSamples: 12 });
  assert.ok(samplePoints.some((s) => s.sampleRole === 'opening' && s.timestampSec <= 0.15));

  const syntheticSamples = [
    // 1) black_frame opening (t=0.04s)
    {
      frameId: 'f_open',
      timestampSec: 0.04,
      sceneId: 'saas_s1',
      sampleRole: 'opening' as const,
      blackPixelRatio: 0.99,
      meanLuma: 1,
      width: 1080,
      height: 1920,
      dataUri: 'data:image/png;base64,AA==',
      sha256: 'hash_open',
    },
    // 2) static_scene pair (> 3.5s)
    {
      frameId: 'f_stat_start',
      timestampSec: 4.7,
      sceneId: 'saas_s2',
      sampleRole: 'static_start' as const,
      pairId: 'static_saas_s2',
      blackPixelRatio: 0.05,
      meanLuma: 82,
      width: 1080,
      height: 1920,
      dataUri: 'data:image/png;base64,BB==',
      sha256: 'identical_hash_s2',
    },
    {
      frameId: 'f_stat_end',
      timestampSec: 8.1,
      sceneId: 'saas_s2',
      sampleRole: 'static_end' as const,
      pairId: 'static_saas_s2',
      blackPixelRatio: 0.05,
      meanLuma: 82,
      width: 1080,
      height: 1920,
      dataUri: 'data:image/png;base64,BB==',
      sha256: 'identical_hash_s2',
    },
    // 3) transition_defect dip to black
    {
      frameId: 'f_trans_before',
      timestampSec: 4.14,
      sceneId: 'saas_s1',
      sampleRole: 'transition_before' as const,
      pairId: 'trans_1',
      blackPixelRatio: 0.96,
      meanLuma: 2,
      width: 1080,
      height: 1920,
      dataUri: 'data:image/png;base64,CC==',
      sha256: 'hash_tb',
    },
    {
      frameId: 'f_trans_after',
      timestampSec: 4.26,
      sceneId: 'saas_s2',
      sampleRole: 'transition_after' as const,
      pairId: 'trans_1',
      blackPixelRatio: 0.1,
      meanLuma: 90,
      width: 1080,
      height: 1920,
      dataUri: 'data:image/png;base64,DD==',
      sha256: 'hash_ta',
    },
    // 4) Vision target on s3 & closing s4
    {
      frameId: 'f_s3',
      timestampSec: 10.5,
      sceneId: 'saas_s3',
      sampleRole: 'midpoint' as const,
      blackPixelRatio: 0.05,
      meanLuma: 78,
      width: 1080,
      height: 1920,
      dataUri: 'data:image/png;base64,EE==',
      sha256: 'hash_s3',
    },
    {
      frameId: 'f_close',
      timestampSec: compiled.totalDurationSec - 0.15,
      sceneId: 'saas_s4',
      sampleRole: 'closing' as const,
      blackPixelRatio: 0.05,
      meanLuma: 75,
      width: 1080,
      height: 1920,
      dataUri: 'data:image/png;base64,FF==',
      sha256: 'hash_close',
    },
  ];

  const review = await PostRenderVisualReviewer.reviewFrameSamples({
    contactSheetDataUri: 'data:image/png;base64,SHEET',
    durationSec: compiled.totalDurationSec,
    samples: syntheticSamples,
    contract,
    timelineItems: leakedItems as any,
    audioSummary: {
      hasAudioStream: true,
      durationSec: compiled.totalDurationSec,
      audioEndSec: compiled.totalDurationSec - 3.2,
      trailingSilenceSec: 3.2, // triggers BOTH audio_alignment (>0.5s) AND trailing_silence (>1.5s)
      rms: 0.2,
      peak: 0.9,
    },
    pacingConfig: {
      aspectRatio: '9:16',
      platform: 'tiktok',
      totalDurationSec: compiled.totalDurationSec,
    },
    visionProvider: {
      reviewRenderedStoryboardFrames: async ({ scenesSpec }) => {
        const s3Spec = scenesSpec.find((s) => s.sceneId.startsWith('saas_s3')) || scenesSpec[0];
        const s4Spec = scenesSpec.find((s) => s.sceneId.startsWith('saas_s4')) || scenesSpec[0];
        return {
          overallVerdict: 'needs_repair',
          overallScore: 4,
          audioVisualSyncAssessment: 'mismatch',
          sceneReviews: [
            {
              sceneId: s3Spec.sceneId,
              visualQualityScore: 3,
              narrativeMismatch: true,
              irrelevantOrPollutedVisual: true,
              clippedOrOverlappingText: true,
              blackOrEmptyFrame: false,
              logoIssue: 'none',
              repetitiveMotifWithPreviousScene: true,
              defectSummary: 'Clipped metric headline over mismatched stock and repeated glass motif',
              recommendedFix: 'adjust_typography',
            },
            {
              sceneId: s4Spec.sceneId,
              visualQualityScore: 7,
              narrativeMismatch: false,
              irrelevantOrPollutedVisual: false,
              clippedOrOverlappingText: false,
              blackOrEmptyFrame: false,
              logoIssue: 'none',
              repetitiveMotifWithPreviousScene: false,
              defectSummary: 'Clean frame',
              recommendedFix: 'none',
            },
          ],
          topFindings: ['Detected text clipping, visual mismatch, and repetitive motif'],
          model: 'mock-vision',
          latencyMs: 12,
        } as any;
      },
    },
  });

  const expected10: PostRenderFindingCategory[] = [
    'black_frame',
    'visual_mismatch',
    'metadata_leak',
    'text_clipping',
    'repetitive_visuals',
    'static_scene',
    'transition_defect',
    'audio_alignment',
    'trailing_silence',
    'ending_duration',
  ];
  const foundCats = new Set(review.findings.map((f) => f.category));
  for (const cat of expected10) {
    assert.ok(foundCats.has(cat), `Missing post-render finding category "${cat}". Found: ${Array.from(foundCats).join(', ')}`);
  }
  for (const f of review.findings) {
    assert.ok(f.severity && typeof f.timestampSec === 'number' && 'sceneId' in f && f.explanation && Array.isArray(f.frameEvidence));
  }
  const repFinding = review.findings.find((f) => f.category === 'repetitive_visuals');
  assert.strictEqual(repFinding?.severity, 'medium');
  assert.strictEqual(repFinding?.observedDefect, true);

  // 2c. type === 'scene' repair updates elements + baseline + TargetedSceneCorrector syncs typography & textAndTypography
  const s3SceneItem = mat.timelineItems.find((i) => i.type === 'scene' && i.sceneId === 'saas_s3')!;
  const clipFinding = review.findings.find((f) => f.category === 'text_clipping' && f.sceneId === 'saas_s3')!;
  assert.ok(clipFinding && clipFinding.timelineItemIds.includes(s3SceneItem.id));
  const proposal = buildApprovedTextRepairProposal(clipFinding, mat.timelineItems);
  assert.ok(proposal && proposal.action === 'reduce_text_size');
  const repairedItems = applyApprovedTextRepair(mat.timelineItems, proposal);
  assert.ok(repairedItems, 'Expected type === "scene" reduce_text_size repair to succeed');
  const repairedS3 = repairedItems.find((i) => i.id === s3SceneItem.id)!;
  const origHeadline = s3SceneItem.motionGraphics!.elements.find((e) => e.type === 'text')!;
  const repHeadline = repairedS3.motionGraphics!.elements.find((e) => e.id === origHeadline.id)!;
  assert.ok((repHeadline.fontSize || 0) < (origHeadline.fontSize || 0), 'Expected MotionGraphics element fontSize reduced');
  const baselineEl = repairedS3.motionGraphics!.baseline?.elements.find((e) => e.id === origHeadline.id);
  assert.strictEqual(baselineEl?.fontSize, repHeadline.fontSize, 'Baseline fontSize must stay synchronized');

  const syncedCorrector = TargetedSceneCorrector.applyApprovedNativeTimelineRepair({
    finding: clipFinding,
    contract,
    timelineItems: mat.timelineItems,
    proposal,
  });
  assert.ok(syncedCorrector, 'TargetedSceneCorrector must support type === "scene" repair');

  // Also check typography + textAndTypography lockstep repair inside TargetedSceneCorrector
  const dupePlan = buildScenarioPlan('saas_ad', '16:9');
  const longHl = 'A VERY LONG DISPLAY HEADLINE EXCEEDING SIXTY FOUR CHARACTERS FOR LAYOUT CHECKS';
  if (dupePlan.scenes[1].artDirection && dupePlan.scenes[0].artDirection) {
    dupePlan.scenes[1].artDirection.negativeSpaceZone = dupePlan.scenes[0].artDirection.negativeSpaceZone;
  }
  if (dupePlan.scenes[1].typography) dupePlan.scenes[1].typography.headline = longHl;
  if (dupePlan.scenes[1].textAndTypography?.headline) dupePlan.scenes[1].textAndTypography.headline.text = longHl;
  const preRes = TargetedSceneCorrector.applyDeterministicPreRenderRepairs({
    plan: dupePlan,
    compiledProject: SceneCompiler.compileProductionPlan(dupePlan),
    preRenderReport: {
      passed: false,
      failingSceneIds: [dupePlan.scenes[1].sceneId],
      issues: [
        {
          sceneId: dupePlan.scenes[1].sceneId,
          sceneNumber: 2,
          code: 'ADJACENT_LAYOUT_CLASH',
          severity: 'error',
          message: 'Same negative space zone across adjacent scenes',
          repairAction: 'adjust_layout_typography',
        },
      ],
      recommendedRepairsByScene: {
        [dupePlan.scenes[1].sceneId]: { sceneId: dupePlan.scenes[1].sceneId, action: 'adjust_layout_typography', reason: 'Fix layout' },
      },
      summary: 'Layout clash',
    } as any,
    requestedDurationSec: dupePlan.totalDurationSec,
    resolvedAssets: {},
    resolvedSceneBackdrops: {},
  });
  assert.strictEqual(
    preRes.plan.scenes[1].typography?.headline,
    preRes.plan.scenes[1].textAndTypography?.headline?.text,
    'TargetedSceneCorrector must keep typography and textAndTypography synchronized'
  );

  // 2d. Atomic Rollback & Max-Attempt Cap
  const validBlob = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'video/mp4' });
  const initialTimeline = structuredClone(mat.timelineItems);
  let committedTimeline: TimelineItem[] = initialTimeline;

  const crashRollback = await executeAtomicRepairAttempt({
    currentTimeline: initialTimeline,
    lastValidBlob: validBlob,
    proposal,
    attempts: 0,
    triedFindingIds: [],
    baselineSevereCount: 1,
    runReExport: async () => {
      throw new Error('Simulated WebCodecs crash');
    },
    onCommitTimeline: (t) => {
      committedTimeline = t;
    },
    onRollbackTimeline: (snap) => {
      committedTimeline = snap;
    },
  });
  assert.strictEqual(crashRollback.status, 'rolled_back');
  assert.strictEqual(crashRollback.activeBlob, validBlob, 'Must preserve lastValidBlob on crash rollback');
  assert.deepStrictEqual(committedTimeline, initialTimeline, 'Must atomically restore preRepairSnapshot');

  const degradeRollback = await executeAtomicRepairAttempt({
    currentTimeline: initialTimeline,
    lastValidBlob: validBlob,
    proposal,
    attempts: 1,
    triedFindingIds: [],
    baselineSevereCount: 1,
    runReExport: async () => ({ blob: new Blob([new Uint8Array([9, 9])]), severeCount: 3 }),
  });
  assert.strictEqual(degradeRollback.status, 'rolled_back');
  assert.strictEqual(degradeRollback.activeBlob, validBlob, 'Must rollback when repaired severeCount worsens');

  const capped = await executeAtomicRepairAttempt({
    currentTimeline: initialTimeline,
    lastValidBlob: validBlob,
    proposal,
    attempts: MAX_POST_RENDER_REPAIR_ATTEMPTS,
    triedFindingIds: [],
    runReExport: async () => ({ blob: validBlob }),
  });
  assert.strictEqual(capped.status, 'rejected_cap', 'Must enforce MAX_POST_RENDER_REPAIR_ATTEMPTS = 2');

  const duplicateFinding = await executeAtomicRepairAttempt({
    currentTimeline: initialTimeline,
    lastValidBlob: validBlob,
    proposal,
    attempts: 0,
    triedFindingIds: [proposal.findingId],
    runReExport: async () => ({ blob: validBlob }),
  });
  assert.strictEqual(duplicateFinding.status, 'rejected_cap', 'Must reject retrying an already-attempted findingId');

  console.log(
    `  [PASS 2] 10-Category Post-Render Critic, 9:16 Aspect Contact Sheet (${cell916.imageWidth}x${cell916.imageHeight}), Type=Scene Repair & Atomic Rollback verified`
  );
}

// ---------------------------------------------------------------------------
// 3. Audio Headroom Investigation (VO=1.0 + SFX=0.42 + DuckedMusic=0.19 -> Soft Limiter)
// ---------------------------------------------------------------------------
function testAudioHeadroomAndSoftLimiter(): void {
  const sampleRate = 48000;
  const totalSamples = 4800; // 100ms probe
  let rawPeak = 0;
  let limitedPeak = 0;
  let sumSqRaw = 0;
  let sumSqLim = 0;

  for (let i = 0; i < totalSamples; i++) {
    const theta = (2 * Math.PI * 220 * i) / sampleRate;
    const vo = 1.0 * Math.sin(theta);
    const sfx = 0.42 * Math.sin(theta * 2.5);
    const duckedMusic = 0.19 * Math.sin(theta * 0.5);
    const raw = vo + sfx + duckedMusic;
    const limited = applySoftLimiter(raw);

    rawPeak = Math.max(rawPeak, Math.abs(raw));
    limitedPeak = Math.max(limitedPeak, Math.abs(limited));
    sumSqRaw += raw * raw;
    sumSqLim += limited * limited;
  }

  const rawRms = Math.sqrt(sumSqRaw / totalSamples);
  const limitedRms = Math.sqrt(sumSqLim / totalSamples);

  assert.strictEqual(applySoftLimiter(0.85), 0.85, 'Limiter must be 100% linear below 0.92 knee');
  assert.ok(rawPeak > 1.0, `Expected combined VO(1.0)+SFX(0.42)+Music(0.19) rawPeak > 1.0, got ${rawPeak}`);
  assert.ok(limitedPeak <= 0.985, `Expected soft-limited peak <= 0.985, got ${limitedPeak}`);
  assert.ok(AudioPipeline.applySoftLimiter(1.61) <= 0.985);

  // Document conflict between creative-quality-and-engine-selector.test.ts:250 and AudioExportQualityGate.ts:168-170:
  // Lowering VO to <= 0.9 breaks AudioExportQualityGate's -16 LUFS clarity threshold (< 0.9 warning).
  // Keeping VO default = 1.0 + transparent soft-knee limiter gives BOTH full -16 LUFS clarity AND <= 0.985 peak protection.
  const arPlan = buildScenarioPlan('saas_ad', '16:9');
  const compiledVo1 = SceneCompiler.compileProductionPlan(arPlan, {
    resolvedVoiceovers: {
      saas_s1: { url: 'https://assets.mock.local/vo/s1.mp3', durationSec: 3.8, voiceId: 'v1' },
      saas_s2: { url: 'https://assets.mock.local/vo/s2.mp3', durationSec: 3.8, voiceId: 'v1' },
      saas_s3: { url: 'https://assets.mock.local/vo/s3.mp3', durationSec: 3.8, voiceId: 'v1' },
      saas_s4: { url: 'https://assets.mock.local/vo/s4.mp3', durationSec: 2.5, voiceId: 'v1' },
    },
    resolvedSfx: {
      saas_s1_sfx_0: { url: 'https://assets.mock.local/sfx/whoosh.mp3', durationSec: 1.0, title: 'Whoosh' },
    },
    resolvedMusic: {
      url: 'https://assets.mock.local/music/bed.mp3',
      durationSec: 20,
      volume: 0.22,
      title: 'Bed',
      provider: 'synthesized_ambient_score',
    },
  });
  const voTracks = compiledVo1.masterTimelineItems.filter((i) => i.type === 'voice');
  assert.ok(voTracks.every((v) => v.volume === 1.0), 'VO default volume must remain 1.0');
  const auditVo1 = auditCompiledAudioComposition({
    compiledProject: compiledVo1,
    plan: arPlan,
    requestedDurationSec: arPlan.totalDurationSec,
    requireAllPlannedVoiceovers: false,
  });
  assert.ok(
    !auditVo1.warnings.some((w) => w.includes('under-shoot -16 LUFS')),
    'VO=1.0 satisfies AudioExportQualityGate -16 LUFS target without headroom warning'
  );

  // Confirm why VO=0.85 would trigger AudioExportQualityGate warning
  const loweredVoProject = structuredClone(compiledVo1);
  for (const item of loweredVoProject.masterTimelineItems) {
    if (item.type === 'voice') item.volume = 0.85;
  }
  const auditVo085 = auditCompiledAudioComposition({
    compiledProject: loweredVoProject,
    plan: arPlan,
    requestedDurationSec: arPlan.totalDurationSec,
    requireAllPlannedVoiceovers: false,
  });
  assert.ok(
    auditVo085.warnings.some((w) => w.includes('under-shoot -16 LUFS')),
    'Lowering VO <= 0.9 triggers AudioExportQualityGate -16 LUFS warning (root cause of test conflict at creative-quality-and-engine-selector.test.ts:250)'
  );

  console.log(
    `  [PASS 3] Audio Headroom & Soft Limiter verified (rawPeak=${rawPeak.toFixed(3)} -> limitedPeak=${limitedPeak.toFixed(4)}, rawRms=${rawRms.toFixed(3)}, limRms=${limitedRms.toFixed(3)}, VO=1.0 preserved)`
  );
}

async function runAllBatch5Scenarios(): Promise<void> {
  console.log('=== Running Batch 5 Creative Scenarios, Post-Render Critic & Audio Limiter Suite (Zero Paid APIs) ===');
  await testFourScenariosBothAspects();
  await testPostRenderCriticAndAtomicRollback();
  testAudioHeadroomAndSoftLimiter();
  console.log('=== ALL BATCH 5 SCENARIO, CRITIC & AUDIO TESTS PASSED ===');
}

runAllBatch5Scenarios().catch((err) => {
  console.error('Batch 5 scenario suite failed:', err);
  process.exit(1);
});
