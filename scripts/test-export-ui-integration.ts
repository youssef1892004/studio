/**
 * Phase 7A: Export UI + Preview Runtime Integration Verification Suite
 *
 * Verifies:
 * 1. Export UI -> Canonical Export Configuration mapping
 * 2. Resolution selection -> Correct composition-aware dimensions (16:9, 9:16, 1:1, 4:5, 4K, custom)
 * 3. FPS selection -> Correct frame plan and total frames
 * 4. Quality preset -> Real encoder configuration (CRF, preset)
 * 5. Export pre-flight rejection with actionable error message
 * 6. Preview runtime -> CanonicalComposition
 * 7. Timeline -> Preview synchronization
 * 8. Preview -> Export parity
 * 9. Browser resize independence
 * 10. Rapid scrubbing backpressure
 * 11. Missing asset handling
 * 12. Export cancellation
 */

import {
  TimelineNormalizer,
  FrameEvaluator,
  ExportValidator,
  ExportFramePlanBuilder,
  CanonicalExportRenderer,
  ExportParityEngine,
  ExportEngineError,
  AdaptiveViewportEngine,
  RenderBackpressureQueue,
} from '../src/lib/composition';
import { TimelineItem } from '../src/lib/types';
import { EXPORT_PRESETS, ExportPresetId } from '../src/lib/export-presets';

async function runExportUIIntegrationTests() {
  console.log('==================================================');
  console.log('MUEJAM EXPORT UI + PREVIEW RUNTIME INTEGRATION (PHASE 7A)');
  console.log('12-Gate Architectural Verification Suite');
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

  const items: TimelineItem[] = [
    {
      id: 'v1',
      type: 'video',
      content: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/video1.mp4',
      url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/video1.mp4',
      start: 0,
      duration: 10,
      layerIndex: 0,
      mediaStartOffset: 2.0,
      playbackRate: 1.0,
      volume: 0.8,
    },
    {
      id: 'img1',
      type: 'image',
      content: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/logo.png',
      url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/logo.png',
      start: 1,
      duration: 5,
      layerIndex: 1,
      transform: { x: 50, y: 50, scale: 1.2, rotation: 0 } as any,
    },
  ];

  const comp = TimelineNormalizer.normalize({ projectId: 'p_7a', timelineItems: items, fps: 30 });

  // 1. Export UI -> Canonical Export Configuration mapping
  const uiSettings = {
    presetId: 'balanced_30' as ExportPresetId,
    resolution: '1080p' as const,
    format: 'mp4' as const,
    width: 1920,
    height: 1080,
    fps: 30,
    crf: 23,
    videoCodec: 'libx264',
    audioCodec: 'aac',
  };
  const exportPlan = ExportFramePlanBuilder.buildPlan(comp, uiSettings);
  check(exportPlan.width === 1920 && exportPlan.height === 1080 && exportPlan.fps === 30, '1. Export UI maps to Canonical Export Configuration (1920x1080 @ 30 FPS)');

  // 2. Resolution Selection (16:9, 9:16, 1:1, 4:5, 4K)
  const comp9_16 = TimelineNormalizer.normalize({
    projectId: 'p_7a_vertical',
    timelineItems: items,
    fps: 30,
    preset: { id: '9:16', name: 'Vertical', width: 1080, height: 1920, ratio: 9 / 16, description: '' },
  });
  const plan9_16 = ExportFramePlanBuilder.buildPlan(comp9_16);
  check(plan9_16.width === 1080 && plan9_16.height === 1920, '2. 9:16 resolution generates 1080x1920 vertical plan without distortion');

  // 3. FPS Selection (24, 30, 60 FPS)
  const comp60 = TimelineNormalizer.normalize({ projectId: 'p_7a_60', timelineItems: items, fps: 60 });
  const plan60 = ExportFramePlanBuilder.buildPlan(comp60, { width: 1920, height: 1080, fps: 60, format: 'mp4' });
  check(plan60.fps === 60 && plan60.totalFrames === 600, '3. 60 FPS selection calculates 600 total frames for 10.0s video');

  // 4. Quality Presets (Fast, Balanced, Pro)
  const fastPreset = EXPORT_PRESETS['fast_30'];
  const balancedPreset = EXPORT_PRESETS['balanced_30'];
  const proPreset = EXPORT_PRESETS['pro_30'];
  check(fastPreset.crf === 30 && balancedPreset.crf === 23 && proPreset.crf === 18, '4. Quality presets map to technical CRF profiles (Fast=30, Balanced=23, Pro=18)');

  // 5. Pre-flight Validation
  let preflightCaught = false;
  try {
    ExportValidator.validate({
      id: 'bad_p',
      name: 'Bad',
      width: 0,
      height: 0,
      fps: -1,
      durationFrames: 0,
      durationSeconds: 0,
      pixelAspectRatio: 1.0,
      background: { color: '#000', blurBackground: false, padding: { top: 0, bottom: 0, left: 0, right: 0 } },
      layers: [],
      audioLayers: [],
      version: 1,
    });
  } catch (e: any) {
    if (e instanceof ExportEngineError) {
      preflightCaught = true;
    }
  }
  check(preflightCaught, '5. Export pre-flight validation catches and blocks invalid configuration');

  // 6. Preview Runtime -> CanonicalComposition
  const evalFrame = FrameEvaluator.evaluate(comp, 60); // 2.0s
  check(evalFrame.frameNumber === 60 && evalFrame.activeVisualLayers.length === 2, '6. Preview runtime evaluates CanonicalComposition at frame 60 (2 active layers)');

  // 7. Timeline -> Preview Synchronization
  const evalStart = FrameEvaluator.evaluate(comp, 0);
  check(evalStart.activeVisualLayers.length === 1 && evalStart.activeVisualLayers[0].layer.id === 'v1', '7. Timeline start (0.0s) synchronizes to preview frame 0');

  // 8. Preview -> Export Parity
  const parity = ExportParityEngine.compareFrameParity(comp, 60);
  check(parity.isIdentical, '8. Preview and Export evaluate 100% identical layer transforms and source times');

  // 9. Browser Resize Independence
  const vpSmall = AdaptiveViewportEngine.calculateAdaptiveViewport({ composition: { width: 1920, height: 1080 }, viewport: { width: 400, height: 225 } });
  const vpLarge = AdaptiveViewportEngine.calculateAdaptiveViewport({ composition: { width: 1920, height: 1080 }, viewport: { width: 1920, height: 1080 } });
  check(comp.width === 1920 && vpSmall.renderWidth === 400 && vpLarge.renderWidth === 1920, '9. Browser resizing scales presentation surface without modifying canonical pixels');

  // 10. Rapid Scrubbing Backpressure
  const queue = new RenderBackpressureQueue();
  queue.enqueue({ frameNumber: 10, reason: 'PLAYHEAD_FRAME_CHANGED', timestamp: 1, isScrubbing: true });
  queue.enqueue({ frameNumber: 20, reason: 'PLAYHEAD_FRAME_CHANGED', timestamp: 2, isScrubbing: true });
  queue.enqueue({ frameNumber: 30, reason: 'PLAYHEAD_FRAME_CHANGED', timestamp: 3, isScrubbing: true });
  const latestReq = queue.dequeue();
  check(latestReq?.frameNumber === 30, '10. Rapid scrubbing backpressure queue drops obsolete frames 10 & 20 and yields 30');

  // 11. Missing Asset Handling
  const missingItems: TimelineItem[] = [{ id: 'vm', type: 'video', content: '', start: 0, duration: 5 }];
  const compMissing = TimelineNormalizer.normalize({ projectId: 'p_miss', timelineItems: missingItems, fps: 30 });
  let missingAssetCaught = false;
  try {
    await CanonicalExportRenderer.exportComposition(compMissing);
  } catch (e: any) {
    if (e instanceof ExportEngineError && e.details.code === 'EXPORT_ASSET_MISSING') {
      missingAssetCaught = true;
    }
  }
  check(missingAssetCaught, '11. Missing asset fails fast before encoding with EXPORT_ASSET_MISSING');

  // 12. Export Cancellation
  const cancelToken = { isCancelled: true };
  let cancelCaught = false;
  try {
    await CanonicalExportRenderer.exportComposition(comp, { cancellationToken: cancelToken });
  } catch (e: any) {
    if (e instanceof ExportEngineError && e.details.code === 'EXPORT_CANCELLED') {
      cancelCaught = true;
    }
  }
  check(cancelCaught, '12. Export cancellation aborts cleanly with EXPORT_CANCELLED');

  console.log('\n==============================================');
  console.log(`PHASE 7A SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('==============================================\n');

  if (failed > 0) process.exit(1);
}

runExportUIIntegrationTests();
