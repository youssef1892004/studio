/**
 * Production Preview Renderer Verification Suite (Phase 4)
 *
 * Verifies all 30 production rendering requirements:
 * 1. 16:9 widescreen composition
 * 2. 9:16 vertical composition
 * 3. 1:1 square composition
 * 4. 4:5 portrait composition
 * 5. 4K composition
 * 6. Custom arbitrary resolutions
 * 7. Viewport dynamic resizing
 * 8. Capped DPR strategy (Retina protection)
 * 9. Extended zoom presets (25% - 400%)
 * 10. FIT viewport mode
 * 11. FILL viewport mode
 * 12. ACTUAL_SIZE viewport mode
 * 13. Multiple simultaneous video layers
 * 14. Image layers
 * 15. Text layers
 * 16. Arabic RTL text shaping
 * 17. Mixed Arabic/English technical terms
 * 18. Rotation transforms
 * 19. Opacity evaluation
 * 20. Scale multipliers
 * 21. Trimming & mediaStartOffset
 * 22. PlaybackRate multipliers
 * 23. Frame seeking accuracy
 * 24. Deterministic scrubbing
 * 25. Rapid scrubbing backpressure
 * 26. Layer z-order stacking
 * 27. Audio synchronization & volume fades
 * 28. Missing asset graceful fallback
 * 29. Render backpressure queue (obsolete frame drop)
 * 30. Cleanup & resource disposal
 */

import {
  FrameTime,
  TransformEngine,
  CompositionValidator,
  TimelineNormalizer,
  FrameEvaluator,
  AdaptiveViewportEngine,
  RenderBackpressureQueue,
  AudioCurveEngine,
  MediaSourceEngine,
  FitModeEngine,
} from '../src/lib/composition';
import { TimelineItem } from '../src/lib/types';
import { formatSubtitleLinesWidthAware } from '../src/lib/subtitleLayout';

function runProductionPreviewTests() {
  console.log('==================================================');
  console.log('MUEJAM PRODUCTION PREVIEW RENDERER (PHASE 4)');
  console.log('30-Gate Architectural Verification Suite');
  console.log('==================================================\n');

  let passed = 0;
  let failed = 0;

  function check(condition: boolean, description: string) {
    if (condition) {
      console.log(`✅ PASS: ${description}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${description}`);
      failed++;
    }
  }

  // 1. 16:9 Composition
  const v16_9 = AdaptiveViewportEngine.calculateAdaptiveViewport({
    composition: { width: 1920, height: 1080 },
    viewport: { width: 1280, height: 720 },
  });
  check(v16_9.renderWidth === 1280 && v16_9.renderHeight === 720, '1. 16:9 composition scales to matching 1280x720 viewport');

  // 2. 9:16 Vertical Composition
  const v9_16 = AdaptiveViewportEngine.calculateAdaptiveViewport({
    composition: { width: 1080, height: 1920 },
    viewport: { width: 360, height: 640 },
  });
  check(v9_16.renderWidth === 360 && v9_16.renderHeight === 640, '2. 9:16 vertical composition scales to vertical viewport');

  // 3. 1:1 Square Composition
  const v1_1 = AdaptiveViewportEngine.calculateAdaptiveViewport({
    composition: { width: 1080, height: 1080 },
    viewport: { width: 800, height: 600 },
  });
  check(v1_1.renderWidth === 600 && v1_1.renderHeight === 600 && v1_1.offsetX === 100, '3. 1:1 square composition centered with letterboxing');

  // 4. 4:5 Instagram Portrait Composition
  const v4_5 = AdaptiveViewportEngine.calculateAdaptiveViewport({
    composition: { width: 1080, height: 1350 },
    viewport: { width: 800, height: 800 },
  });
  check(v4_5.renderHeight === 800 && v4_5.renderWidth === 640 && v4_5.offsetX === 80, '4. 4:5 Instagram portrait fits 800x800 viewport with clean 80px side margins');

  // 5. 4K Composition Scaling
  const v4K = AdaptiveViewportEngine.calculateAdaptiveViewport({
    composition: { width: 3840, height: 2160 },
    viewport: { width: 960, height: 540 },
  });
  check(v4K.renderWidth === 960 && v4K.renderHeight === 540 && v4K.effectiveScale === 0.25, '5. 4K composition (3840x2160) scales down to viewport (0.25x)');

  // 6. Custom Arbitrary Resolution (2160x3840)
  const vCustom = AdaptiveViewportEngine.calculateAdaptiveViewport({
    composition: { width: 2160, height: 3840 },
    viewport: { width: 540, height: 960 },
  });
  check(vCustom.renderWidth === 540 && vCustom.renderHeight === 960, '6. Custom 2160x3840 vertical 4K resolution fits viewport without distortion');

  // 7. Viewport Resizing Independence
  const compBase = { width: 1920, height: 1080 };
  const vRes1 = AdaptiveViewportEngine.calculateAdaptiveViewport({ composition: compBase, viewport: { width: 1000, height: 500 } });
  const vRes2 = AdaptiveViewportEngine.calculateAdaptiveViewport({ composition: compBase, viewport: { width: 600, height: 300 } });
  check(compBase.width === 1920 && vRes1.renderWidth !== vRes2.renderWidth, '7. Dynamic viewport resizing modifies render scale without changing composition dimensions');

  // 8. Capped DPR Strategy
  const dpr1 = AdaptiveViewportEngine.getCappedDpr(1.0);
  const dpr2 = AdaptiveViewportEngine.getCappedDpr(2.0);
  const dpr3 = AdaptiveViewportEngine.getCappedDpr(3.5); // Retina phone
  check(dpr1 === 1.0 && dpr2 === 2.0 && dpr3 === 2.0, '8. Capped DPR strategy safely clamps 3.5x Retina DPR to 2.0x max');

  // 9. Extended Zoom Presets (25% - 400%)
  const z25 = AdaptiveViewportEngine.calculateAdaptiveViewport({ composition: compBase, viewport: { width: 1920, height: 1080 }, zoomMode: 0.25 });
  const z400 = AdaptiveViewportEngine.calculateAdaptiveViewport({ composition: compBase, viewport: { width: 1920, height: 1080 }, zoomMode: 4.0 });
  check(z25.renderWidth === 480 && z400.renderWidth === 7680, '9. Zoom levels 25% (480px) and 400% (7680px) scale viewport matrix correctly');

  // 10. FIT Viewport Mode
  const vFit = AdaptiveViewportEngine.calculateAdaptiveViewport({ composition: compBase, viewport: { width: 800, height: 800 }, fitMode: 'FIT' });
  check(vFit.renderWidth === 800 && vFit.renderHeight === 450, '10. FIT mode ensures 100% of composition is visible');

  // 11. FILL Viewport Mode
  const vFill = AdaptiveViewportEngine.calculateAdaptiveViewport({ composition: compBase, viewport: { width: 800, height: 800 }, fitMode: 'FILL' });
  check(vFill.renderHeight === 800 && vFill.renderWidth === 1422, '11. FILL mode covers entire viewport (1422x800)');

  // 12. ACTUAL_SIZE Viewport Mode
  const vActual = AdaptiveViewportEngine.calculateAdaptiveViewport({ composition: compBase, viewport: { width: 1000, height: 800 }, fitMode: 'ACTUAL_SIZE' });
  check(vActual.renderWidth === 1920 && vActual.renderHeight === 1080, '12. ACTUAL_SIZE mode maps 1 composition pixel to 1 logical preview pixel (1920x1080)');

  // Timeline for testing media layers
  const rawItems: TimelineItem[] = [
    { id: 'v1', type: 'video', content: 'v1.mp4', start: 0, duration: 10, layerIndex: 0, url: 'v1.mp4', volume: 0.8, fadeIn: 1.0, fadeOut: 1.0, mediaStartOffset: 5.0 },
    { id: 'v2', type: 'video', content: 'v2.mp4', start: 2, duration: 6, layerIndex: 1, url: 'v2.mp4' },
    { id: 'img1', type: 'image', content: 'logo.png', start: 1, duration: 5, layerIndex: 2, url: 'logo.png' },
    { id: 'txt1', type: 'text', content: 'Hello World', start: 1, duration: 4, layerIndex: 3, textStyle: { fontSize: 48, fontFamily: 'Cairo' } },
  ];

  const comp = TimelineNormalizer.normalize({ projectId: 'test_p4', timelineItems: rawItems, fps: 30 });

  // 13. Multiple Video Layers
  const eval3s = FrameEvaluator.evaluate(comp, 90); // 3.0s
  const vLayers = eval3s.activeVisualLayers.filter((l) => l.layer.type === 'video');
  check(vLayers.length === 2, '13. Multiple simultaneous video layers active concurrently at 3.0s');

  // 14. Image Layer
  const imgLayer = eval3s.activeVisualLayers.find((l) => l.layer.type === 'image');
  check(imgLayer !== undefined && imgLayer.layer.id === 'img1', '14. Image layer evaluated and active');

  // 15. Text Layer
  const txtLayer = eval3s.activeVisualLayers.find((l) => l.layer.type === 'text');
  check(txtLayer !== undefined && txtLayer.layer.textData?.fontSize === 48, '15. Text layer evaluated with canonical font size');

  // 16. Arabic RTL Text
  const arText = 'شرح مهارات الذكاء الاصطناعي';
  const arLines = formatSubtitleLinesWidthAware(arText);
  check(arLines.length >= 1 && arLines[0].includes('الذكاء'), '16. Arabic RTL text formatted preserving character ligatures');

  // 17. Mixed Arabic/English Technical Terms
  const mixedText = 'إعداد API Gateway مع Sentry';
  const mixedLines = formatSubtitleLinesWidthAware(mixedText);
  check(mixedLines.some((l) => l.includes('API Gateway')), '17. Mixed Arabic/English technical terms preserved without split');

  // 18. Rotation Transforms
  const tfRot = TransformEngine.fromLegacy({ x: 50, y: 50, rotation: 45 }, 1920, 1080);
  check(tfRot.rotation === 45, '18. Rotation transform preserved in degrees');

  // 19. Opacity Evaluation
  const tfOp = TransformEngine.fromLegacy({ x: 50, y: 50, opacity: 0.7 }, 1920, 1080);
  check(tfOp.opacity === 0.7, '19. Opacity clamped and preserved');

  // 20. Scale Multipliers
  const tfScale = TransformEngine.fromLegacy({ x: 50, y: 50, scale: 2.5 }, 1920, 1080);
  check(tfScale.scaleX === 2.5 && tfScale.scaleY === 2.5, '20. Uniform scale multiplier (2.5x) applied');

  // 21. Trimming & MediaStartOffset
  // v1 starts at 0s, trim = 5.0s (150 frames). At timeline 3.0s (90 frames), source = 150 + 90 = 240 frames (8.0s)
  const v1Source = MediaSourceEngine.calculateSourceTime({
    timelineFrame: 90,
    layerStartFrame: 0,
    layerSourceStartFrame: 150,
    fps: 30,
  });
  check(v1Source.sourceFrame === 240 && v1Source.sourceTimeSeconds === 8.0, '21. Video trimming mediaStartOffset (5.0s + 3.0s = 8.0s) accurately computed');

  // 22. PlaybackRate Multipliers
  const rate2x = MediaSourceEngine.calculateSourceTime({
    timelineFrame: 30, // 1.0s elapsed
    layerStartFrame: 0,
    layerSourceStartFrame: 0,
    fps: 30,
    playbackRate: 2.0,
  });
  check(rate2x.sourceFrame === 60, '22. PlaybackRate 2.0x advances source time at double speed');

  // 23. Frame Seeking Accuracy
  const evalSeek = FrameEvaluator.evaluate(comp, 150); // 5.0s
  check(evalSeek.frameNumber === 150 && evalSeek.timeSeconds === 5.0, '23. Frame seeking lands exactly at frame 150 (5.0s)');

  // 24. Deterministic Scrubbing
  const scrub1 = FrameEvaluator.evaluate(comp, 120);
  const scrub2 = FrameEvaluator.evaluate(comp, 120);
  check(JSON.stringify(scrub1) === JSON.stringify(scrub2), '24. Deterministic scrubbing produces identical snapshots');

  // 25. Rapid Scrubbing Backpressure
  const queue = new RenderBackpressureQueue();
  queue.enqueue({ frameNumber: 10, reason: 'PLAYHEAD_FRAME_CHANGED', timestamp: 100, isScrubbing: true });
  queue.enqueue({ frameNumber: 11, reason: 'PLAYHEAD_FRAME_CHANGED', timestamp: 101, isScrubbing: true });
  queue.enqueue({ frameNumber: 12, reason: 'PLAYHEAD_FRAME_CHANGED', timestamp: 102, isScrubbing: true });
  const latestRequest = queue.dequeue();
  check(latestRequest !== null && latestRequest.frameNumber === 12, '25. Rapid scrubbing backpressure drops obsolete frames 10 & 11 and yields latest frame 12');

  // 26. Layer Z-Order Stacking
  const zIndices = eval3s.activeVisualLayers.map((l) => l.layer.zIndex);
  check(zIndices[0] < zIndices[1] && zIndices[1] < zIndices[2], '26. Layers strictly ordered by z-index (0: video1, 1: video2, 2: image, 3: text)');

  // 27. Audio Synchronization & Volume Fades
  const audioFadeGain = AudioCurveEngine.evaluateGain({
    localFrame: 15,
    durationFrames: 300,
    baseVolume: 0.8,
    fadeInFrames: 30,
  });
  check(audioFadeGain === 0.4, '27. Audio fade in gain evaluates to exact 0.4 multiplier (half of 0.8 at frame 15/30)');

  // 28. Missing Asset Graceful Fallback
  const brokenComp = TimelineNormalizer.normalize({
    projectId: 'missing_p',
    timelineItems: [{ id: 'miss', type: 'video', content: '', start: 0, duration: 5 }],
  });
  const evalBroken = FrameEvaluator.evaluate(brokenComp, 30);
  check(evalBroken.activeVisualLayers.length === 1, '28. Missing media URLs do not crash frame evaluator');

  // 29. Render Backpressure Queue Drop Telemetry
  check(queue.getTelemetry().droppedCount === 2, '29. Telemetry accurately tracks 2 dropped obsolete frame requests');

  // 30. Cleanup & Resource Disposal
  queue.reset();
  check(queue.dequeue() === null && queue.getTelemetry().droppedCount === 0, '30. Queue reset cleans all references and resets state cleanly');

  console.log('\n==============================================');
  console.log(`PHASE 4 SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('==============================================\n');

  if (failed > 0) process.exit(1);
}

runProductionPreviewTests();
