import assert from 'assert';
import { DeterministicMotionGraphicsCanvasRenderer } from '@/lib/motion-graphics/canvas-renderer';
import { compileMotionGraphicsDocument } from '@/lib/motion-graphics/compiler';
import { evaluateMotionSceneAtTime } from '@/lib/motion-graphics/evaluator';
import { SUPPORTED_PROCEDURAL_FX_KINDS } from '@/lib/motion-graphics/procedural-fx-canvas';
import { MotionCompatibilityWarning, MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import { SoftwareCanvas2DContext } from './software-canvas-2d';

const RENDER_W = 480;
const RENDER_H = 270;

interface PixelRegionStats {
  matchingPixels: number;
  centroidX: number;
  centroidY: number;
  bboxWidth: number;
  bboxHeight: number;
}

function renderToSoftwareBuffer(
  doc: MotionGraphicsDocument,
  timeSec: number,
  onCompatibilityWarning?: (w: MotionCompatibilityWarning) => void
): SoftwareCanvas2DContext {
  const ctx = new SoftwareCanvas2DContext(RENDER_W, RENDER_H);
  DeterministicMotionGraphicsCanvasRenderer.renderScene(
    ctx as unknown as CanvasRenderingContext2D,
    doc,
    timeSec,
    RENDER_W,
    RENDER_H,
    undefined,
    onCompatibilityWarning ? { onCompatibilityWarning } : undefined
  );
  return ctx;
}

function countFramePixelDiff(a: Uint8ClampedArray, b: Uint8ClampedArray, channelThreshold: number = 6): number {
  assert.strictEqual(a.length, b.length);
  let diffPixels = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (
      Math.abs(a[i] - b[i]) > channelThreshold ||
      Math.abs(a[i + 1] - b[i + 1]) > channelThreshold ||
      Math.abs(a[i + 2] - b[i + 2]) > channelThreshold ||
      Math.abs(a[i + 3] - b[i + 3]) > channelThreshold
    ) {
      diffPixels++;
    }
  }
  return diffPixels;
}

function measureColorMaskStats(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  predicate: (r: number, g: number, b: number, a: number) => boolean
): PixelRegionStats {
  let count = 0;
  let sumX = 0;
  let sumY = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (predicate(pixels[idx], pixels[idx + 1], pixels[idx + 2], pixels[idx + 3])) {
        count++;
        sumX += x;
        sumY += y;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (count === 0) {
    return { matchingPixels: 0, centroidX: 0, centroidY: 0, bboxWidth: 0, bboxHeight: 0 };
  }
  return {
    matchingPixels: count,
    centroidX: sumX / count,
    centroidY: sumY / count,
    bboxWidth: maxX - minX + 1,
    bboxHeight: maxY - minY + 1,
  };
}

function buildSyntheticVisualParityScene(options?: {
  disableProceduralFx?: boolean;
  freezeCamera?: boolean;
}): MotionGraphicsDocument {
  return {
    id: 'synthetic_visual_parity_scene',
    name: 'Synthetic Visual Parity Scene',
    aspectRatio: '16:9',
    version: '1.0',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 5.0,
    backgroundColor: '#050811',
    backgroundAnimation: 'none',
    artDirection: {
      themeName: 'tech-hud',
      typographyDirection: 'bold',
      compositionLanguage: 'asymmetric',
      shapeLanguage: 'diagrammatic',
      lightingAtmosphere: 'clean-flat',
      backgroundTreatment: { type: 'solid' },
      palette: {
        background: '#050811',
        surface: '#0F172A',
        surfaceBorder: '#1E293B',
        primary: '#06B6D4',
        secondary: '#3B82F6',
        accent: '#22D3EE',
        highlight: '#38BDF8',
        text: '#F8FAFC',
        textMuted: '#94A3B8',
      },
    },
    metadata: options?.freezeCamera
      ? {}
      : {
          cameraRig: {
            enabled: true,
            startScale: 1.0,
            endScale: 1.24,
            startXPercent: -3.0,
            endXPercent: 3.0,
            startYPercent: -1.5,
            endYPercent: 1.5,
            startRotateDeg: -0.6,
            endRotateDeg: 0.8,
            perspectivePx: 1350,
            startRotateXDeg: 1.5,
            endRotateXDeg: -1.5,
            startRotateYDeg: -2.0,
            endRotateYDeg: 2.0,
            parallaxStrength: 1.0,
            pulses: [{ startSec: 1.45, scaleDelta: 0.04, durationSec: 0.6 }],
          },
        },
    elements: [
      ...(options?.disableProceduralFx
        ? []
        : [
            {
              id: 'fx_layer_streams',
              name: 'Procedural Data Streams',
              type: 'procedural_fx' as const,
              fxKind: 'data_streams',
              x: 0,
              y: 360,
              width: 1920,
              height: 420,
              rotation: 0,
              scale: 1,
              opacity: 0.95,
              zIndex: 4,
              startTime: 0,
              duration: 5.0,
              fillColor: '#06B6D4',
              highlightColor: '#22D3EE',
              enterAnimation: { preset: 'none' as const, duration: 0 },
              exitAnimation: { preset: 'none' as const, duration: 0 },
            },
          ]),
      {
        id: 'depth_layer_far',
        name: 'Far Depth Visual Plate (Red Channel Marker)',
        type: 'shape',
        x: 340,
        y: 680,
        width: 240,
        height: 150,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 8,
        depthFactor: 0.55,
        startTime: 0,
        duration: 5.0,
        backgroundColor: '#FF2040',
        enterAnimation: { preset: 'none', duration: 0 },
        exitAnimation: { preset: 'none', duration: 0 },
      },
      {
        id: 'depth_layer_near',
        name: 'Near Foreground Visual Plate (Green Channel Marker)',
        type: 'shape',
        x: 1320,
        y: 680,
        width: 240,
        height: 150,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 18,
        depthFactor: 1.85,
        startTime: 0,
        duration: 5.0,
        backgroundColor: '#10FF50',
        enterAnimation: { preset: 'none', duration: 0 },
        exitAnimation: { preset: 'none', duration: 0 },
      },
      {
        id: 'hero_typewriter_title',
        name: 'Hero Typewriter Headline',
        type: 'text',
        content: 'MUEJAM DETERMINISTIC CANVAS PARITY ENGINE',
        x: 220,
        y: 120,
        width: 1480,
        height: 140,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 25,
        depthFactor: 1.0,
        startTime: 0.2,
        duration: 4.8,
        fontSize: 64,
        fontWeight: '800',
        textAlign: 'left',
        color: '#FFE600',
        highlightColor: '#FFE600',
        enterAnimation: { preset: 'typewriter_reveal', duration: 2.4 },
        exitAnimation: { preset: 'none', duration: 0 },
      },
    ] as any,
  };
}

function testSyntheticVisualParityAcrossTimestamps(): void {
  const timestamps = [0.5, 1.5, 3.0, 4.5] as const;
  const fullScene = buildSyntheticVisualParityScene();
  const noFxScene = buildSyntheticVisualParityScene({ disableProceduralFx: true });

  const frames = timestamps.map((t) => renderToSoftwareBuffer(fullScene, t));
  const noFxFrames = timestamps.map((t) => renderToSoftwareBuffer(noFxScene, t));
  const evals = timestamps.map((t) => evaluateMotionSceneAtTime(fullScene, t, 1920, 1080));

  // 1. Determinism: rendering identical timestamps again produces byte-identical RGBA output
  for (let i = 0; i < timestamps.length; i++) {
    const repeat = renderToSoftwareBuffer(fullScene, timestamps[i]);
    assert.strictEqual(
      Buffer.compare(Buffer.from(frames[i].pixels), Buffer.from(repeat.pixels)),
      0,
      `Frame at ${timestamps[i]}s must be bit-for-bit deterministic across repeated renders`
    );
  }

  // 2. Procedural FX pixel contribution & temporal motion across 0.5s, 1.5s, 3.0s, 4.5s
  for (let i = 0; i < timestamps.length; i++) {
    const fxContributionPixels = countFramePixelDiff(frames[i].pixels, noFxFrames[i].pixels);
    assert.ok(
      fxContributionPixels > 250,
      `Procedural FX at ${timestamps[i]}s must produce measurable Canvas pixels (got ${fxContributionPixels})`
    );
  }
  // Isolate pure procedural FX animation across timestamps
  const fxOnlyDoc: MotionGraphicsDocument = {
    ...fullScene,
    metadata: {},
    elements: fullScene.elements.filter((el) => el.id === 'fx_layer_streams'),
  };
  const fxFrames = timestamps.map((t) => renderToSoftwareBuffer(fxOnlyDoc, t));
  for (let i = 0; i < timestamps.length - 1; i++) {
    const temporalFxDiff = countFramePixelDiff(fxFrames[i].pixels, fxFrames[i + 1].pixels);
    assert.ok(
      temporalFxDiff > 80,
      `Procedural FX must animate deterministically between ${timestamps[i]}s and ${timestamps[i + 1]}s (diff=${temporalFxDiff})`
    );
  }

  // 3. Camera push & pan + differential per-layer parallax in rendered pixels
  const farStats = frames.map((f) =>
    measureColorMaskStats(f.pixels, RENDER_W, RENDER_H, (r, g, b, a) => a > 200 && r > 210 && g < 70 && b < 100)
  );
  const nearStats = frames.map((f) =>
    measureColorMaskStats(f.pixels, RENDER_W, RENDER_H, (r, g, b, a) => a > 200 && g > 210 && r < 70 && b < 120)
  );

  for (let i = 0; i < timestamps.length; i++) {
    assert.ok(farStats[i].matchingPixels > 300, `Far depth layer must render at ${timestamps[i]}s`);
    assert.ok(nearStats[i].matchingPixels > 300, `Near depth layer must render at ${timestamps[i]}s`);
  }

  // Camera push-in (zoomStart 1.0 -> zoomEnd 1.24): rendered pixel area & bbox grow from 0.5s -> 4.5s
  assert.ok(
    farStats[3].matchingPixels > farStats[0].matchingPixels &&
      nearStats[3].matchingPixels > nearStats[0].matchingPixels,
    `Camera push-in must scale up rendered layers from 0.5s to 4.5s (far: ${farStats[0].matchingPixels}->${farStats[3].matchingPixels}, near: ${nearStats[0].matchingPixels}->${nearStats[3].matchingPixels})`
  );

  // Differential parallax: near layer (depthFactor=1.85) scales & shifts strongly vs far layer (depthFactor=0.55)
  const farScaleGrowthRatio = farStats[3].matchingPixels / farStats[0].matchingPixels;
  const nearScaleGrowthRatio = nearStats[3].matchingPixels / nearStats[0].matchingPixels;
  assert.ok(
    nearScaleGrowthRatio > farScaleGrowthRatio + 0.12,
    `Foreground layer (depth 1.85) must experience stronger camera push scale growth than far layer (depth 0.55): near=${nearScaleGrowthRatio.toFixed(3)} vs far=${farScaleGrowthRatio.toFixed(3)}`
  );

  const farEval0 = evals[0].find((e) => e.element.id === 'depth_layer_far')!;
  const farEval3 = evals[3].find((e) => e.element.id === 'depth_layer_far')!;
  const nearEval0 = evals[0].find((e) => e.element.id === 'depth_layer_near')!;
  const nearEval3 = evals[3].find((e) => e.element.id === 'depth_layer_near')!;
  const farPanDelta = Math.hypot(
    farEval3.cameraTransform!.txPx - farEval0.cameraTransform!.txPx,
    farEval3.cameraTransform!.tyPx - farEval0.cameraTransform!.tyPx
  );
  const nearPanDelta = Math.hypot(
    nearEval3.cameraTransform!.txPx - nearEval0.cameraTransform!.txPx,
    nearEval3.cameraTransform!.tyPx - nearEval0.cameraTransform!.tyPx
  );
  assert.ok(
    nearPanDelta > farPanDelta * 2.5,
    `Foreground parallax pan displacement (${nearPanDelta.toFixed(1)}px) must exceed far layer (${farPanDelta.toFixed(1)}px)`
  );

  // 4. Deterministic typewriter progression across 0.5s, 1.5s, 3.0s, 4.5s
  const titleStrings = evals.map(
    (ev) => String(ev.find((e) => e.element.id === 'hero_typewriter_title')!.displayValue || '')
  );
  const titlePixels = frames.map(
    (f) =>
      measureColorMaskStats(f.pixels, RENDER_W, RENDER_H, (r, g, b, a) => a > 200 && r > 220 && g > 195 && b < 60)
        .matchingPixels
  );

  assert.ok(
    titleStrings[0].length > 0 &&
      titleStrings[0].length < titleStrings[1].length &&
      titleStrings[1].length < titleStrings[2].length &&
      titleStrings[2] === 'MUEJAM DETERMINISTIC CANVAS PARITY ENGINE' &&
      titleStrings[3] === 'MUEJAM DETERMINISTIC CANVAS PARITY ENGINE',
    `Typewriter text must progress monotonically across 0.5s->1.5s->3.0s->4.5s: ${JSON.stringify(titleStrings)}`
  );
  assert.ok(
    titlePixels[0] > 20 && titlePixels[1] > titlePixels[0] && titlePixels[2] > titlePixels[1],
    `Rendered typewriter glyph pixels must grow across 0.5s (${titlePixels[0]}) -> 1.5s (${titlePixels[1]}) -> 3.0s (${titlePixels[2]})`
  );

  console.log(
    `  [Visual Parity] PASS — FX pixels@1.5s=${countFramePixelDiff(frames[1].pixels, noFxFrames[1].pixels)}, ` +
      `parallax ratio near/far=${nearScaleGrowthRatio.toFixed(2)}/${farScaleGrowthRatio.toFixed(2)}, ` +
      `typewriter chars=[${titleStrings.map((s) => s.length).join(' -> ')}]`
  );
}

function testAllNineProceduralFxPrimitivesOnCanvas(): void {
  assert.strictEqual(SUPPORTED_PROCEDURAL_FX_KINDS.length, 9, 'Expected 9 canonical procedural_fx primitives');

  for (const fxKind of SUPPORTED_PROCEDURAL_FX_KINDS) {
    const doc: MotionGraphicsDocument = {
      id: `fx_smoke_${fxKind}`,
      name: `FX Smoke ${fxKind}`,
      aspectRatio: '16:9',
      version: '1.0',
      width: 1920,
      height: 1080,
      fps: 30,
      duration: 5.0,
      backgroundColor: '#04070E',
      backgroundAnimation: 'none',
      elements: [
        {
          id: `el_${fxKind}`,
          name: fxKind,
          type: 'procedural_fx',
          fxKind,
          x: 0,
          y: 0,
          width: 1920,
          height: 1080,
          rotation: 0,
          scale: 1,
          opacity: 1,
          zIndex: 5,
          startTime: 0,
          duration: 5.0,
          fillColor: '#06B6D4',
          strokeColor: '#3B82F6',
          highlightColor: '#F59E0B',
          enterAnimation: { preset: 'none', duration: 0 },
          exitAnimation: { preset: 'none', duration: 0 },
        } as any,
      ],
    };

    const baselineDoc: MotionGraphicsDocument = { ...doc, elements: [] };
    const warnings: MotionCompatibilityWarning[] = [];
    const bgFrame = renderToSoftwareBuffer(baselineDoc, 0.5);
    const frameEarly = renderToSoftwareBuffer(doc, 0.5, (w) => warnings.push(w));
    const frameMid = renderToSoftwareBuffer(doc, 2.8, (w) => warnings.push(w));

    assert.strictEqual(warnings.length, 0, `Supported procedural_fx "${fxKind}" must emit 0 compatibility warnings`);

    const visibleEarly = countFramePixelDiff(frameEarly.pixels, bgFrame.pixels);
    const visibleMid = countFramePixelDiff(frameMid.pixels, bgFrame.pixels);
    const temporalMotion = countFramePixelDiff(frameEarly.pixels, frameMid.pixels);

    assert.ok(
      Math.max(visibleEarly, visibleMid) > 120,
      `procedural_fx "${fxKind}" must render visible pixels on Native Timeline Canvas (early=${visibleEarly}, mid=${visibleMid})`
    );
    assert.ok(
      temporalMotion > 20,
      `procedural_fx "${fxKind}" must animate between t=0.5s and t=2.8s (diff=${temporalMotion})`
    );
  }

  console.log(`  [Procedural FX] PASS — All 9 procedural_fx primitives render & animate deterministically on Canvas 2D`);
}

function testMissingAnimationPresetsAndPropertiesKeyframes(): void {
  const doc: MotionGraphicsDocument = {
    id: 'presets_and_keyframes_doc',
    name: 'Presets and Keyframes Doc',
    aspectRatio: '16:9',
    version: '1.0',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 4.0,
    backgroundColor: '#050811',
    backgroundAnimation: 'none',
    elements: [
      {
        id: 'ar_typewriter',
        name: 'Arabic Typewriter',
        type: 'text',
        content: 'منصة معجم للإنتاج المرئي الاحترافي بالذكاء الاصطناعي',
        x: 200,
        y: 100,
        width: 1520,
        height: 120,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 10,
        startTime: 0,
        endTime: 4.0,
        enterAnimation: { preset: 'typewriter_reveal', duration: 2.0 },
        exitAnimation: { preset: 'glitch_out', duration: 0.6 },
      },
      {
        id: 'glitch_el',
        name: 'Glitch Jitter Card',
        type: 'card',
        x: 200,
        y: 300,
        width: 400,
        height: 160,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 11,
        startTime: 0,
        endTime: 4.0,
        backgroundColor: '#1E293B',
        enterAnimation: { preset: 'glitch_jitter', duration: 0.8 },
        exitAnimation: { preset: 'wipe_out', duration: 0.5 },
      },
      {
        id: 'strobe_el',
        name: 'Strobe Flash Overlay',
        type: 'shape',
        x: 700,
        y: 300,
        width: 400,
        height: 160,
        rotation: 0,
        scale: 1,
        opacity: 0.9,
        zIndex: 12,
        startTime: 0,
        endTime: 4.0,
        background: 'radial-gradient(circle, rgba(56,189,248,0.8) 0%, rgba(0,0,0,0) 70%)',
        mixBlendMode: 'screen',
        enterAnimation: { preset: 'strobe_flash', duration: 0.9 },
        exitAnimation: { preset: 'zoom_out', duration: 0.5 },
      },
      {
        id: 'scanline_el',
        name: 'Scanline Sweep Beam',
        type: 'shape',
        x: 0,
        y: 500,
        width: 1920,
        height: 16,
        rotation: 0,
        scale: 1,
        opacity: 0.85,
        zIndex: 13,
        startTime: 0,
        endTime: 2.0,
        backgroundColor: '#22D3EE',
        enterAnimation: { preset: 'scanline_sweep', duration: 1.6 },
        exitAnimation: { preset: 'pop_out', duration: 0.3 },
      },
      {
        id: 'curtain_and_props_kf',
        name: 'Curtain + Properties Keyframes',
        type: 'shape',
        x: 400,
        y: 700,
        width: 600,
        height: 100,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 14,
        startTime: 0,
        endTime: 4.0,
        backgroundColor: '#06B6D4',
        enterAnimation: { preset: 'curtain_reveal', duration: 1.0 },
        continuousAnimation: 'breathing_glow',
        keyframes: [
          { id: 'kf1', time: 1.0, easing: 'linear', properties: { dx: 0, dy: 0, scaleX: 1.0, scaleY: 1.0 } },
          { id: 'kf2', time: 3.0, easing: 'linear', properties: { dx: 120, dy: -40, scaleX: 1.5, scaleY: 0.8 } },
        ],
      },
    ] as any,
  };

  assert.strictEqual(
    DeterministicMotionGraphicsCanvasRenderer.inspectCompatibility(doc).length,
    0,
    'All newly implemented presets must pass compatibility inspection cleanly'
  );

  // Arabic word-by-word typewriter reveal (linear/eased whole-word progression without splitting ligatures)
  const arCursorOn = evaluateMotionSceneAtTime(doc, 0.2, 1920, 1080).find((e) => e.element.id === 'ar_typewriter')!;
  const arEarly = evaluateMotionSceneAtTime(doc, 0.45, 1920, 1080).find((e) => e.element.id === 'ar_typewriter')!;
  const arMid = evaluateMotionSceneAtTime(doc, 1.0, 1920, 1080).find((e) => e.element.id === 'ar_typewriter')!;
  const arFull = evaluateMotionSceneAtTime(doc, 2.2, 1920, 1080).find((e) => e.element.id === 'ar_typewriter')!;
  assert.strictEqual(arCursorOn.showTypewriterCursor, true, 'Typewriter cursor must blink ON at t=0.2s');
  assert.strictEqual(Boolean(arEarly.showTypewriterCursor), false, 'Typewriter cursor must blink OFF at t=0.45s');
  assert.strictEqual(String(arEarly.displayValue ?? '').trim(), 'منصة معجم للإنتاج');
  assert.ok(String(arMid.displayValue ?? '').length > String(arEarly.displayValue ?? '').length);
  assert.strictEqual(arFull.displayValue, 'منصة معجم للإنتاج المرئي الاحترافي بالذكاء الاصطناعي');

  // glitch_out exit displacement & opacity slicing at t = 3.72s
  const arExit = evaluateMotionSceneAtTime(doc, 3.72, 1920, 1080).find((e) => e.element.id === 'ar_typewriter')!;
  assert.ok(arExit.opacity < 1 && arExit.x !== 200, 'glitch_out must jitter X and drop opacity during exit window');

  // glitch_jitter active burst displacement (cycle < 0.16 at t=0.08s) vs calm interval (t=0.25s)
  const glitchBurst = evaluateMotionSceneAtTime(doc, 0.08, 1920, 1080).find((e) => e.element.id === 'glitch_el')!;
  const glitchCalm = evaluateMotionSceneAtTime(doc, 0.25, 1920, 1080).find((e) => e.element.id === 'glitch_el')!;
  assert.ok(glitchBurst.x !== 200 || glitchBurst.y !== 300, 'glitch_jitter must displace X/Y deterministically during burst window');
  assert.strictEqual(glitchCalm.x, 200, 'glitch_jitter returns to resting X between periodic bursts');

  // strobe_flash multi-burst opacity modulation (step=1 odd at 0.10s vs step=2 even at 0.15s)
  const strobeT1 = evaluateMotionSceneAtTime(doc, 0.10, 1920, 1080).find((e) => e.element.id === 'strobe_el')!;
  const strobeT2 = evaluateMotionSceneAtTime(doc, 0.15, 1920, 1080).find((e) => e.element.id === 'strobe_el')!;
  assert.notStrictEqual(strobeT1.opacity, strobeT2.opacity, 'strobe_flash must oscillate opacity across burst phases');

  // scanline_sweep vertical sweep across canvas height
  const scanEarly = evaluateMotionSceneAtTime(doc, 0.2, 1920, 1080).find((e) => e.element.id === 'scanline_el')!;
  const scanLate = evaluateMotionSceneAtTime(doc, 1.4, 1920, 1080).find((e) => e.element.id === 'scanline_el')!;
  assert.ok(scanLate.y > scanEarly.y + 400, `scanline_sweep must sweep Y downward (${scanEarly.y} -> ${scanLate.y})`);

  // curtain_reveal center_x wipe + MotionKeyframe.properties (dx, dy, scaleX, scaleY)
  const curtainMid = evaluateMotionSceneAtTime(doc, 0.5, 1920, 1080).find((e) => e.element.id === 'curtain_and_props_kf')!;
  assert.strictEqual(curtainMid.wipeDirection, 'center_x');
  assert.ok((curtainMid.wipeProgress ?? 0) > 0.2 && (curtainMid.wipeProgress ?? 0) < 0.95);

  const propsMid = evaluateMotionSceneAtTime(doc, 2.0, 1920, 1080).find((e) => e.element.id === 'curtain_and_props_kf')!;
  assert.ok(Math.abs(propsMid.x - 460) < 1, `Expected dx=+60 at t=2.0s (got x=${propsMid.x})`);
  assert.ok(Math.abs(propsMid.y - 680) < 1, `Expected dy=-20 at t=2.0s (got y=${propsMid.y})`);
  assert.ok(Math.abs((propsMid.scaleX ?? 1) - 1.25) < 0.02, `Expected scaleX=1.25 (got ${propsMid.scaleX})`);
  assert.ok(Math.abs((propsMid.scaleY ?? 1) - 0.9) < 0.02, `Expected scaleY=0.90 (got ${propsMid.scaleY})`);

  // Render on Canvas 2D including CSS radial-gradient shape fill + screen blend
  const rendered = renderToSoftwareBuffer(doc, 0.5);
  assert.strictEqual(DeterministicMotionGraphicsCanvasRenderer.getLastRenderWarnings().length, 0);
  const nonEmpty = countFramePixelDiff(rendered.pixels, new Uint8ClampedArray(rendered.pixels.length));
  assert.ok(nonEmpty > 1000, 'Presets & CSS gradient shapes must rasterize cleanly onto Canvas 2D');

  console.log('  [Animation Presets & Keyframes] PASS — All missing presets, RTL typewriter, CSS gradients, and .properties keyframes verified');
}

function testLegacyBackwardsCompatibilityAndUnsupportedWarnings(): void {
  // 1. Legacy percentage-space document (no coordinateSpace, flat keyframes, legacy presets)
  const legacyDoc: MotionGraphicsDocument = {
    id: 'legacy_percentage_doc',
    name: 'Legacy Percentage Doc',
    aspectRatio: '16:9',
    version: '1.0',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 4.0,
    backgroundColor: '#0B1120',
    elements: [
      {
        id: 'legacy_card',
        name: 'Legacy Stat Card',
        type: 'card',
        content: '99.9% Uptime',
        x: 10,
        y: 20,
        width: 30,
        height: 20,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 1,
        startTime: 0,
        endTime: 4.0,
        backgroundColor: '#1E293B',
        enterAnimation: { preset: 'fade-up', duration: 0.6 },
        exitAnimation: { preset: 'fade', duration: 0.4 },
        keyframes: [
          { time: 1.0, opacity: 1, scale: 1.0 },
          { time: 3.0, opacity: 0.85, scale: 1.1 },
        ],
      },
    ] as any,
  };

  assert.strictEqual(DeterministicMotionGraphicsCanvasRenderer.inspectCompatibility(legacyDoc).length, 0);
  const legacyEval = evaluateMotionSceneAtTime(legacyDoc, 2.0, 1920, 1080)[0];
  assert.strictEqual(Math.round(legacyEval.x), 192);
  assert.strictEqual(Math.round(legacyEval.width), 576);
  assert.ok(Math.abs(legacyEval.scale - 1.05) < 0.01);
  const legacyRendered = renderToSoftwareBuffer(legacyDoc, 2.0);
  assert.ok(countFramePixelDiff(legacyRendered.pixels, new Uint8ClampedArray(legacyRendered.pixels.length)) > 500);

  // 2. Unsupported primitives must NEVER be silently ignored
  const unsupportedDoc: MotionGraphicsDocument = {
    id: 'unsupported_primitives_doc',
    name: 'Unsupported Primitives Doc',
    aspectRatio: '16:9',
    version: '1.0',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 3.0,
    backgroundColor: '#050811',
    elements: [
      {
        id: 'bad_fx',
        name: 'Unimplemented FX',
        type: 'procedural_fx',
        fxKind: 'quantum_fluid_simulation_v9',
        x: 0,
        y: 0,
        width: 800,
        height: 600,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 1,
        startTime: 0,
        endTime: 3.0,
      },
      {
        id: 'bad_preset',
        name: 'Unknown Preset Text',
        type: 'text',
        content: 'Hello',
        x: 100,
        y: 100,
        width: 500,
        height: 100,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 2,
        startTime: 0,
        endTime: 3.0,
        enterAnimation: { preset: 'hyperwarp_spin_9000' as any, duration: 0.5 },
      },
      {
        id: 'bad_type',
        name: 'Unknown 3D Mesh',
        type: 'webgl_shader_mesh' as any,
        x: 100,
        y: 300,
        width: 400,
        height: 300,
        rotation: 0,
        scale: 1,
        opacity: 1,
        zIndex: 3,
        startTime: 0,
        duration: 3.0,
      },
    ] as any,
  };

  DeterministicMotionGraphicsCanvasRenderer.clearCompatibilityWarningCache();
  const staticWarnings = DeterministicMotionGraphicsCanvasRenderer.inspectCompatibility(unsupportedDoc);
  assert.strictEqual(staticWarnings.length, 3, 'Expected 3 static compatibility warnings');
  assert.ok(staticWarnings.some((w) => w.code === 'UNSUPPORTED_PROCEDURAL_FX' && w.detail === 'quantum_fluid_simulation_v9'));
  assert.ok(staticWarnings.some((w) => w.code === 'UNSUPPORTED_ANIMATION_PRESET' && w.detail === 'hyperwarp_spin_9000'));
  assert.ok(staticWarnings.some((w) => w.code === 'UNSUPPORTED_ELEMENT_TYPE' && w.detail === 'webgl_shader_mesh'));

  const runtimeCaptured: MotionCompatibilityWarning[] = [];
  const origWarn = console.warn;
  const consoleMessages: string[] = [];
  console.warn = (...args: any[]) => {
    consoleMessages.push(args.join(' '));
  };
  try {
    renderToSoftwareBuffer(unsupportedDoc, 1.0, (w) => runtimeCaptured.push(w));
  } finally {
    console.warn = origWarn;
  }

  assert.strictEqual(runtimeCaptured.length, 3, 'renderScene callback must receive all 3 compatibility warnings');
  assert.strictEqual(DeterministicMotionGraphicsCanvasRenderer.getLastRenderWarnings().length, 3);
  assert.strictEqual(consoleMessages.length, 3, 'Renderer must log deduplicated explicit warnings to console.warn');

  const compiled = compileMotionGraphicsDocument(unsupportedDoc);
  assert.strictEqual(compiled.warnings?.length, 3, 'HTML compiler output must also surface explicit compatibility warnings');

  console.log('  [Legacy Compatibility & Explicit Warnings] PASS — Legacy docs intact & unsupported primitives explicitly surfaced');
}

function runAll(): void {
  console.log('=== Running Native Timeline Canvas 2D Visual Parity & Renderer Regression Suite ===');
  testSyntheticVisualParityAcrossTimestamps();
  testAllNineProceduralFxPrimitivesOnCanvas();
  testMissingAnimationPresetsAndPropertiesKeyframes();
  testLegacyBackwardsCompatibilityAndUnsupportedWarnings();
  console.log('=== ALL CANVAS RENDERER PARITY TESTS PASSED ===');
}

runAll();
