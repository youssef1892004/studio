import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateEasing,
  evaluateMotionSceneAtTime,
  evaluateSpring,
} from '@/lib/motion-graphics/evaluator';
import { DeterministicMotionGraphicsCanvasRenderer } from '@/lib/motion-graphics/canvas-renderer';
import { ensureMotionDocumentFontsLoaded, formatCssFontFamilyList } from '@/lib/motion-graphics/font-preflight';
import type { MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import { evaluateLayerTransition } from '@/lib/composition/transition-evaluator';
import type { CanonicalLayer } from '@/lib/composition/types';
import {
  detectLeakedMetadataCopy,
  sanitizeDisplayCopy,
} from '@/lib/creative-brain/compiler/copy-sanitizer';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import {
  compactProjectAiMetadataForPersistence,
  hydrateProjectAiMetadataFromPersistence,
} from '@/lib/persistence/creative-metadata-compactor';
import type { ProjectAIMetadata } from '@/lib/types';
import { SoftwareCanvas2DContext } from './software-canvas-2d';

// ---------------------------------------------------------------------------
// 1. Slide Entrance & Exit Monotonic Trajectories (Zero Teleport) + Smooth Opacity
// ---------------------------------------------------------------------------
function testSlideTrajectoriesAndSmoothOpacity(): void {
  const doc: MotionGraphicsDocument = {
    id: 'batch1_slides_opacity',
    name: 'Slide & Opacity Verification',
    version: '1.0',
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 3.0,
    backgroundColor: '#0A0D18',
    elements: [
      {
        id: 'slide_down',
        name: 'Slide Down',
        type: 'shape',
        x: 200,
        y: 360,
        width: 240,
        height: 120,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 1,
        startTime: 0,
        duration: 3.0,
        backgroundColor: '#FF2A4A',
        animation: {
          entrance: { type: 'slide_in_down', startTime: 0.05, duration: 0.8, easing: 'easeOutCubic', distance: 160 } as any,
          exit: { type: 'slide_out_down', startTime: 2.2, duration: 0.8, easing: 'linear', distance: 150 } as any,
        },
      },
      {
        id: 'slide_right',
        name: 'Slide Right',
        type: 'shape',
        x: 780,
        y: 360,
        width: 240,
        height: 120,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 2,
        startTime: 0,
        duration: 3.0,
        backgroundColor: '#18E060',
        animation: {
          entrance: { type: 'slide_in_right', startTime: 0.05, duration: 0.8, easing: 'easeOutCubic', distance: 200 } as any,
          exit: { type: 'slide_out_right', startTime: 2.2, duration: 0.8, easing: 'linear', distance: 180 } as any,
        },
      },
      {
        id: 'fade_smooth',
        name: 'Fade Smooth',
        type: 'shape',
        x: 1300,
        y: 360,
        width: 240,
        height: 120,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 3,
        startTime: 0,
        duration: 3.0,
        backgroundColor: '#2E8CFF',
        animation: {
          entrance: { type: 'fade_in', startTime: 0, duration: 1.0, easing: 'linear' },
        },
      },
      {
        id: 'fade_explicit_init',
        name: 'Fade Explicit Initial Opacity',
        type: 'shape',
        x: 1300,
        y: 600,
        width: 240,
        height: 120,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 4,
        startTime: 0,
        duration: 3.0,
        backgroundColor: '#A855F7',
        animation: {
          entrance: { type: 'fade_in', startTime: 0, duration: 1.0, easing: 'linear', initialOpacity: 0.4 } as any,
        },
      },
    ],
  };

  const at = (t: number, id: string) =>
    evaluateMotionSceneAtTime(doc, t, 1920, 1080).find((e) => e.element.id === id)!;

  // slide_in_down: starts above (y = 200), monotonically moves down toward rest (360)
  const sd0 = at(0.0, 'slide_down');
  const sd1 = at(0.08, 'slide_down');
  const sd2 = at(0.35, 'slide_down');
  const sd3 = at(0.9, 'slide_down');
  assert.strictEqual(sd0.y, 200, 'slide_in_down must start above rest at y - distance');
  assert.ok(sd1.y > sd0.y && sd1.y < sd2.y && sd2.y < sd3.y, `slide_in_down must move monotonically downward: ${[sd0.y, sd1.y, sd2.y, sd3.y]}`);
  assert.strictEqual(sd3.y, 360);
  assert.ok(sd1.opacity > 0 && sd1.opacity < 0.25, `slide_in_down opacity must interpolate smoothly from 0 (got ${sd1.opacity})`);

  // slide_out_down: moves downward past rest (> 360)
  const sdExit = at(2.6, 'slide_down');
  assert.ok(sdExit.y > 400, `slide_out_down must slide downward (got y=${sdExit.y})`);

  // slide_in_right: starts right (980), monotonically moves left toward rest (780)
  const sr0 = at(0.0, 'slide_right');
  const sr1 = at(0.08, 'slide_right');
  const sr2 = at(0.35, 'slide_right');
  const sr3 = at(0.9, 'slide_right');
  assert.strictEqual(sr0.x, 980, 'slide_in_right must start at x + distance');
  assert.ok(sr1.x < sr0.x && sr1.x > sr2.x && sr2.x > sr3.x, `slide_in_right must move monotonically to rest: ${[sr0.x, sr1.x, sr2.x, sr3.x]}`);
  assert.strictEqual(sr3.x, 780);

  // slide_out_right: moves right past rest (> 780)
  const srExit = at(2.6, 'slide_right');
  assert.ok(srExit.x > 840, `slide_out_right must slide rightward (got x=${srExit.x})`);

  // fade_in: smooth from 0 (no 0.20 jump) + explicit initialOpacity honored
  assert.strictEqual(at(0.0, 'fade_smooth').opacity, 0);
  assert.ok(Math.abs(at(0.05, 'fade_smooth').opacity - 0.05) < 0.01, 'fade_in at 5% should be ~0.05');
  assert.ok(Math.abs(at(0.0, 'fade_explicit_init').opacity - 0.4) < 0.01, 'explicit initialOpacity must be honored');

  console.log('  [PASS 1] Slide trajectories (zero teleport) & smooth opacity verified');
}

// ---------------------------------------------------------------------------
// 2. Keyframe + Entrance Non-Clobbering, Spring/Expo, Parent Inheritance, ProgressBar
// ---------------------------------------------------------------------------
function testKeyframesSpringParentAndProgress(): void {
  const doc: MotionGraphicsDocument = {
    id: 'batch1_motion_engine',
    name: 'Keyframes + Spring + Parent + Progress',
    version: '1.0',
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 4.0,
    backgroundColor: '#050811',
    elements: [
      {
        id: 'logo_pop_kf',
        name: 'Logo Pop + Pulse Keyframes',
        type: 'shape',
        x: 800,
        y: 400,
        width: 200,
        height: 200,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 10,
        startTime: 0,
        duration: 4.0,
        backgroundColor: '#FFC800',
        animation: { entrance: { type: 'pop_in', startTime: 0, duration: 0.7, easing: 'easeOutBack' } },
        keyframes: [
          { id: 'k1', time: 1.5, properties: { scale: 1.0, opacity: 0.96 } },
          { id: 'k2', time: 2.0, properties: { scale: 1.12, opacity: 1.0 }, easing: 'easeOutQuad' },
        ],
      },
      {
        id: 'parent_card',
        name: 'Parent Group Card',
        type: 'card',
        x: 200,
        y: 500,
        width: 400,
        height: 200,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 5,
        startTime: 0,
        duration: 4.0,
        backgroundColor: '#1E293B',
        animation: { entrance: { type: 'slide_in_up', startTime: 0, duration: 1.0, easing: 'linear', distance: 100 } as any },
      },
      {
        id: 'child_label',
        name: 'Child Label',
        type: 'text',
        parentId: 'parent_card',
        content: 'Child moves with parent',
        x: 220,
        y: 540,
        width: 360,
        height: 60,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 6,
        startTime: 0,
        duration: 4.0,
        color: '#FFFFFF',
      },
      {
        id: 'prog_bar',
        name: 'Animated Progress Bar',
        type: 'progress_bar',
        x: 200,
        y: 800,
        width: 600,
        height: 24,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 8,
        startTime: 0,
        duration: 4.0,
        progressPercent: 80,
        progressDelaySec: 0.2,
        progressDurationSec: 1.0,
        progressEasing: 'linear',
      },
    ],
  };

  const at = (t: number, id: string) =>
    evaluateMotionSceneAtTime(doc, t, 1920, 1080).find((e) => e.element.id === id)!;

  // Logo pop_in MUST NOT be clobbered by future t=1.5s keyframe
  const logoT0 = at(0.0, 'logo_pop_kf');
  const logoT05 = at(0.05, 'logo_pop_kf');
  const logoT20 = at(2.0, 'logo_pop_kf');
  assert.ok(logoT0.opacity < 0.2 && logoT0.scale < 0.9, `pop_in at t=0 must not be clobbered (scale=${logoT0.scale}, op=${logoT0.opacity})`);
  assert.ok(logoT05.scale > logoT0.scale && logoT05.opacity > logoT0.opacity, 'pop_in must animate smoothly during entrance');
  assert.ok(logoT20.scale > 1.05, `future pulse keyframe at t=2.0s must still run (scale=${logoT20.scale})`);

  // Analytical spring & easeOutExpo
  const sp0 = evaluateSpring(0);
  const spMid = evaluateSpring(0.4);
  const sp1 = evaluateSpring(1);
  assert.strictEqual(sp0, 0);
  assert.strictEqual(sp1, 1);
  assert.ok(spMid > 0.7, `spring at 0.4 must advance cleanly (got ${spMid})`);
  assert.strictEqual(evaluateSpring(0.4), spMid, 'evaluateSpring must be pure & deterministic');
  assert.strictEqual(evaluateEasing('easeOutExpo', 0), 0);
  assert.ok(evaluateEasing('easeOutExpo', 0.5) > 0.95);
  assert.strictEqual(evaluateEasing('easeOutExpo', 1), 1);

  // parentId transform & opacity inheritance
  const parentMid = at(0.5, 'parent_card');
  const childMid = at(0.5, 'child_label');
  const parentDeltaY = parentMid.y - 500;
  const childDeltaY = childMid.y - 540;
  assert.ok(Math.abs(parentDeltaY - 50) < 1, `parent slide_in_up at 50% should be +50px (got ${parentDeltaY})`);
  assert.ok(Math.abs(childDeltaY - parentDeltaY) < 1, `child must inherit parent deltaY (parent=${parentDeltaY}, child=${childDeltaY})`);
  assert.ok(Math.abs(childMid.opacity - parentMid.opacity) < 0.05, 'child must inherit parent opacity');

  // progressDurationSec evaluation
  const pBefore = at(0.1, 'prog_bar');
  const pHalf = at(0.7, 'prog_bar');
  const pDone = at(1.4, 'prog_bar');
  assert.strictEqual(pBefore.progress, 0);
  assert.ok(Math.abs(pHalf.progress - 40) < 2, `progress at midpoint should be ~40 (got ${pHalf.progress})`);
  assert.strictEqual(pDone.progress, 80);

  console.log('  [PASS 2] Keyframe non-clobbering, spring/expo, parentId inheritance, & progressDurationSec verified');
}

// ---------------------------------------------------------------------------
// 3. Unified Transition Evaluator Parity (cross_dissolve in/out & directional wipes)
// ---------------------------------------------------------------------------
function testTransitionEvaluatorParity(): void {
  const makeLayer = (transition: CanonicalLayer['transition']): CanonicalLayer =>
    ({
      id: 'layer_test',
      type: 'scene',
      startFrame: 0,
      durationFrames: 60,
      zIndex: 1,
      opacity: 1,
      transition,
    }) as unknown as CanonicalLayer;

  // Outgoing cross_dissolve (last 15 frames: frames 45..60)
  const dissolveOutMid = evaluateLayerTransition({
    layer: makeLayer({ id: 'tr_out', presetId: 'cross_dissolve', duration: 0.5, role: 'out' }),
    localFrame: 52,
    localTimeSeconds: 52 / 30,
    fps: 30,
    width: 1920,
    height: 1080,
  });
  assert.strictEqual(dissolveOutMid.active, true);
  assert.strictEqual(dissolveOutMid.isIncoming, false);
  assert.ok(
    dissolveOutMid.opacityMultiplier > 0.2 && dissolveOutMid.opacityMultiplier < 0.85,
    `outgoing cross_dissolve must fade out cleanly (got ${dissolveOutMid.opacityMultiplier})`
  );

  // Incoming cross_dissolve (first 15 frames: frames 0..15)
  const dissolveInMid = evaluateLayerTransition({
    layer: makeLayer({ id: 'tr_in', presetId: 'cross_dissolve', duration: 0.5, role: 'in' }),
    localFrame: 7,
    localTimeSeconds: 7 / 30,
    fps: 30,
    width: 1920,
    height: 1080,
  });
  assert.strictEqual(dissolveInMid.active, true);
  assert.strictEqual(dissolveInMid.isIncoming, true);
  assert.ok(dissolveInMid.opacityMultiplier > 0.2 && dissolveInMid.opacityMultiplier < 0.85);

  // Directional wipes: wipe_left, wipe_right, wipe_up, wipe_down
  for (const presetId of ['wipe_left', 'wipe_right', 'wipe_up', 'wipe_down'] as const) {
    const res = evaluateLayerTransition({
      layer: makeLayer({ id: `tr_${presetId}`, presetId, duration: 0.5, role: 'in' }),
      localFrame: 7,
      localTimeSeconds: 7 / 30,
      fps: 30,
      width: 1920,
      height: 1080,
    });
    assert.strictEqual(res.active, true, `${presetId} must be active at mid-transition`);
    assert.strictEqual(res.clip?.kind, 'rect', `${presetId} must emit rect clip`);
    const insetSum =
      (res.clip?.insetLeft ?? 0) +
      (res.clip?.insetRight ?? 0) +
      (res.clip?.insetTop ?? 0) +
      (res.clip?.insetBottom ?? 0);
    assert.ok(insetSum > 0.2 && insetSum < 0.9, `${presetId} must have active directional inset (sum=${insetSum})`);
  }

  console.log('  [PASS 3] Unified transition-evaluator parity (cross_dissolve in/out + 4 directional wipes) verified');
}

// ---------------------------------------------------------------------------
// 4. Copy Sanitizer & Font Preflight Contracts
// ---------------------------------------------------------------------------
async function testCopySanitizerAndFontPreflight(): Promise<void> {
  const mustBlock = [
    { text: 'Beat 01', opts: { sourceKind: 'ui_card' as const } },
    { text: 'tap phone screen', opts: { sourceKind: 'badge' as const } },
    { text: 'launch and weave', opts: { sourceKind: 'badge' as const } },
    { text: 'conductor', opts: { sourceKind: 'ui_card' as const } },
    { text: 'clip fragments', opts: { sourceKind: 'ui_card' as const } },
    { text: 'light rays', opts: { sourceKind: 'ui_card' as const } },
    { text: 'Show effortless creation: from idea to polished video', opts: { sourceKind: 'supporting_copy' as const } },
    { text: 'Visualize smooth server autoscaling', opts: { sourceKind: 'supporting_copy' as const } },
    { text: 'negative_space_zone', opts: { sourceKind: 'general' as const } },
    { text: 'slide_in_up', opts: { sourceKind: 'general' as const } },
    { text: 'Tap & Trigger', opts: { language: 'ar', direction: 'rtl' as const, sourceKind: 'badge' as const } },
    { text: 'Lock Frame', opts: { language: 'ar', direction: 'rtl' as const, sourceKind: 'badge' as const } },
    { text: 'Real-time studio orchestration workflow', opts: { language: 'ar', direction: 'rtl' as const, sourceKind: 'ui_card' as const } },
  ];

  for (const item of mustBlock) {
    const det = detectLeakedMetadataCopy(item.text, item.opts);
    assert.strictEqual(det.leaked, true, `Expected leak detection for "${item.text}"`);
    assert.strictEqual(sanitizeDisplayCopy(item.text, item.opts), undefined, `Expected sanitizeDisplayCopy to drop "${item.text}"`);
  }

  // Legitimate audience copy MUST pass through intact
  assert.strictEqual(
    sanitizeDisplayCopy('إخراج سينمائي فوري مع Muejam V3', { language: 'ar', direction: 'rtl', sourceKind: 'headline' }),
    'إخراج سينمائي فوري مع Muejam V3'
  );
  assert.strictEqual(
    sanitizeDisplayCopy('The AI Director Awakens', { language: 'en', direction: 'ltr', sourceKind: 'headline' }),
    'The AI Director Awakens'
  );
  assert.strictEqual(
    sanitizeDisplayCopy('380ms', { language: 'ar', direction: 'rtl', sourceKind: 'badge' }),
    '380ms'
  );

  // Font CSS quoting & SSR-safe font preflight
  const formatted = formatCssFontFamilyList('IBM Plex Sans Arabic, Space Grotesk, sans-serif');
  assert.ok(
    formatted.includes('"IBM Plex Sans Arabic"') &&
      formatted.includes('"Space Grotesk"') &&
      /(?:^|,\s*)sans-serif(?:,|$)/.test(formatted) &&
      !formatted.includes("'IBM Plex Sans Arabic, Space Grotesk"),
    `Unexpected CSS font stack: ${formatted}`
  );
  await ensureMotionDocumentFontsLoaded(null, 100); // SSR no-op

  console.log('  [PASS 4] Copy sanitizer leak blocking & font-preflight contracts verified');
}

// ---------------------------------------------------------------------------
// 5. Arabic RTL Canvas Renderer: Zero-Jump Typewriter, highlightWords, 0px Overflow, letterSpacing=0
// ---------------------------------------------------------------------------
function testArabicRtlCanvasRendering(): void {
  const doc: MotionGraphicsDocument = {
    id: 'batch1_arabic_rtl_canvas',
    name: 'Arabic RTL Verification',
    version: '1.0',
    aspectRatio: '9:16',
    width: 1080,
    height: 1920,
    fps: 30,
    duration: 4.5,
    backgroundColor: '#0E1220',
    metadata: { direction: 'rtl' },
    elements: [
      {
        id: 'ar_tw',
        name: 'Arabic Typewriter',
        type: 'text',
        content: 'إخراج سينمائي فوري مع Muejam V3 بزمن استجابة 380ms لكل مشهد',
        x: 90,
        y: 220,
        width: 900,
        height: 340,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 20,
        startTime: 0,
        duration: 4.5,
        fontSize: 64,
        fontWeight: '800',
        fontFamily: 'Cairo, sans-serif',
        textAlign: 'right',
        direction: 'rtl',
        letterSpacing: 4, // Deliberately non-zero input: Arabic MUST enforce 0px!
        color: '#FFFFFF',
        highlightColor: '#00E5FF',
        highlightWords: ['Muejam V3', '380ms'],
        animation: { entrance: { type: 'typewriter_reveal', duration: 2.2 } },
      },
      {
        id: 'ar_card',
        name: 'Tight Card',
        type: 'card',
        x: 120,
        y: 1080,
        width: 840,
        height: 180,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 15,
        startTime: 0,
        duration: 4.5,
        backgroundColor: '#1E293B',
        borderColor: '#F59E0B',
        borderWidth: 3,
        borderRadius: 20,
      },
      {
        id: 'ar_overflow',
        name: 'Tight Card Overflow Text',
        type: 'text',
        content: 'هذا نص عربي طويل جداً داخل بطاقة ضيقة يحتوي على تفاصيل تقنية مثل 4K 60fps HDR10 ويجب ألا يتجاوز حدود البطاقة أبداً عند التصيير على الكانفاس',
        x: 150,
        y: 1100,
        width: 780,
        height: 140,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 25,
        startTime: 0,
        duration: 4.5,
        fontSize: 44,
        fontWeight: '700',
        fontFamily: 'Cairo, sans-serif',
        textAlign: 'right',
        direction: 'rtl',
        color: '#FFE066',
      },
    ],
  };

  const renderAt = (t: number) => {
    const ctx = new SoftwareCanvas2DContext(270, 480);
    DeterministicMotionGraphicsCanvasRenderer.renderScene(
      ctx as unknown as CanvasRenderingContext2D,
      doc,
      t,
      270,
      480
    );
    return ctx;
  };

  const ctx08 = renderAt(0.8);
  const ctx24 = renderAt(2.4);

  // 5a. letterSpacing=0px enforced for all Arabic draws
  const arDraws = ctx24.textDraws.filter((d) => /[\u0600-\u06FF]/.test(d.text));
  assert.ok(arDraws.length >= 2, 'Expected Arabic text draw calls');
  for (const d of arDraws) {
    assert.strictEqual(d.direction, 'rtl', `Arabic draw "${d.text}" must use rtl direction`);
    assert.strictEqual(d.letterSpacing, '0px', `Arabic draw "${d.text}" must enforce letterSpacing=0px (got ${d.letterSpacing})`);
  }

  // 5b. Zero-jump typewriter: first line screenY must stay identical between t=0.8s and t=2.4s
  const tw08 = ctx08.textDraws.filter((d) => d.screenY < 160);
  const tw24 = ctx24.textDraws.filter((d) => d.screenY < 160);
  assert.ok(tw08.length >= 1 && tw24.length >= 2, `Expected progressive lines (t=0.8: ${tw08.length}, t=2.4: ${tw24.length})`);
  assert.strictEqual(
    tw08[0].screenY,
    tw24[0].screenY,
    `Typewriter Line 1 jumped vertically (${tw08[0].screenY} -> ${tw24[0].screenY})`
  );

  // 5c. highlightWords rendered (cyan #00E5FF pixels present in top headline band)
  let cyanHighlightPx = 0;
  for (let y = 40; y < 160; y++) {
    for (let x = 0; x < 270; x++) {
      const i = (y * 270 + x) * 4;
      if (ctx24.pixels[i] < 60 && ctx24.pixels[i + 1] > 170 && ctx24.pixels[i + 2] > 200) {
        cyanHighlightPx++;
      }
    }
  }
  assert.ok(cyanHighlightPx > 100, `Expected highlightWords cyan pixels > 100 (got ${cyanHighlightPx})`);

  // 5d. Zero pixels of tight card text (#FFE066) overflowing outside card vertical bounds (270..315)
  const cardTopPx = Math.floor((1080 / 1920) * 480);
  const cardBottomPx = Math.ceil(((1080 + 180) / 1920) * 480);
  let spilledPx = 0;
  for (let y = 0; y < 480; y++) {
    if (y >= cardTopPx && y <= cardBottomPx) continue;
    for (let x = 0; x < 270; x++) {
      const i = (y * 270 + x) * 4;
      if (ctx24.pixels[i + 3] > 150 && ctx24.pixels[i] > 200 && ctx24.pixels[i + 1] > 180 && ctx24.pixels[i + 2] < 140) {
        spilledPx++;
      }
    }
  }
  assert.strictEqual(spilledPx, 0, `Tight card text overflowed outside bounds (${spilledPx} spilled pixels)`);

  console.log(`  [PASS 5] Arabic RTL verified (0px typewriter jump, ${cyanHighlightPx} highlight px, 0 spilled overflow px, letterSpacing=0px)`);
}

// ---------------------------------------------------------------------------
// 6. Real Fixture Zero-Leak Check + Compactor WeakMap Memoization Regression
// ---------------------------------------------------------------------------
function testFixtureZeroLeaksAndCompactorMemoization(): void {
  const fixturePath = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');
  const plan: CreativeProductionPlan = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const compiled = SceneCompiler.compileProductionPlan(plan, { fpsOverride: 30 });

  // Verify zero leaked timingBeats / objective strings across all compiled scenes
  const forbidden = ['conductor', 'clip fragments', 'light rays', 'tap phone screen', 'launch and weave', 'show effortless creation'];
  for (const sc of compiled.scenes) {
    for (const el of sc.document.elements) {
      if (el.type === 'text' || el.type === 'badge' || el.type === 'card') {
        const txt = String((el as any).content || (el as any).text || (el as any).label || '').trim().toLowerCase();
        for (const bad of forbidden) {
          assert.ok(!txt.includes(bad), `Leaked metadata "${bad}" found in scene ${sc.sceneNumber} element ${el.id}: "${txt}"`);
        }
      }
    }
  }

  // WeakMap memoization: repeated compaction of identical immutable reference returns exact cached reference
  const meta: ProjectAIMetadata = {
    creativeProductionPlan: plan,
    compiledCreativeProject: compiled,
  };
  const c1 = compactProjectAiMetadataForPersistence(meta)!;
  const c2 = compactProjectAiMetadataForPersistence(meta)!;
  assert.strictEqual(c1, c2, 'WeakMap memoization must return exact cached compacted object for identical reference');

  // Idempotent self-memoization on already-compacted output
  const c3 = compactProjectAiMetadataForPersistence(c1)!;
  assert.strictEqual(c3, c1, 'Re-compacting an already-compacted object must short-circuit via WeakMap');

  // New edited clone MUST bypass cache and preserve distinct baseline
  const editedCompiled = structuredClone(compiled);
  const firstText = editedCompiled.scenes[0].document.elements.find((e) => e.type === 'text') || editedCompiled.scenes[0].document.elements[0];
  (firstText as any).content = 'User Hand-Edited Headline';
  const editedMeta: ProjectAIMetadata = { ...meta, compiledCreativeProject: editedCompiled };
  const cEdited = compactProjectAiMetadataForPersistence(editedMeta)!;
  assert.notStrictEqual(cEdited, c1, 'Edited immutable copy must compute fresh compaction');
  assert.ok(cEdited.compiledCreativeProject?.scenes[0].document.baseline, 'Edited scene must retain its baseline');

  // Round-trip hydration still restores masterDocument cleanly
  const hydrated = hydrateProjectAiMetadataFromPersistence(c1)!;
  assert.ok(hydrated.compiledCreativeProject?.masterDocument?.elements.length, 'Hydration must restore masterDocument');

  console.log('  [PASS 6] Fixture zero-leak audit & compactor WeakMap memoization verified');
}

async function main(): Promise<void> {
  console.log('=== Running Batch 1 Targeted Verification Suite (Zero Paid APIs) ===');
  testSlideTrajectoriesAndSmoothOpacity();
  testKeyframesSpringParentAndProgress();
  testTransitionEvaluatorParity();
  await testCopySanitizerAndFontPreflight();
  testArabicRtlCanvasRendering();
  testFixtureZeroLeaksAndCompactorMemoization();
  console.log('=== ALL 6 BATCH 1 VERIFICATION GROUPS PASSED ===');
}

main().catch((err) => {
  console.error('BATCH 1 VERIFICATION FAILED:', err);
  process.exit(1);
});
