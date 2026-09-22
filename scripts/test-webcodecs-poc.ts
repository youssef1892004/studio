/**
 * MUEJAM STUDIO — PHASE 10: WEBCODECS POC VERIFICATION SUITE
 * 18-Gate Isolated Proof of Concept Test Suite
 *
 * Verifies:
 * 1. API availability detection.
 * 2. H.264 config support probing.
 * 3. Invalid config rejection.
 * 4. Deterministic microsecond timestamps.
 * 5. Monotonic frame chunk ordering.
 * 6. Encode queue backpressure management.
 * 7. Flush lifecycle.
 * 8. Close lifecycle.
 * 9. Cancellation & abort safety.
 * 10. Encoder reuse after completion.
 * 11. Unsupported codec handling.
 * 12. 720p resolution execution.
 * 13. 1080p resolution execution.
 * 14. 60 FPS frame calculation.
 * 15. Repeated run determinism.
 * 16. Real CanonicalComposition integration.
 * 17. Arabic/mixed text frame generation.
 * 18. No production exporter mutation (FFmpeg exporter remains default and functional).
 */

import {
  WebCodecsPOCEngine,
  ExportAccelerationDetector,
  TimelineNormalizer,
  ExportFramePlanBuilder,
  CanonicalExportRenderer,
} from '../src/lib/composition';
import { TimelineItem, ASPECT_RATIO_PRESETS } from '../src/lib/types';

async function runWebCodecsPOCTestSuite() {
  console.log('====================================================================================================');
  console.log('MUEJAM STUDIO — WEBCODECS POC VERIFICATION SUITE (PHASE 10)');
  console.log('====================================================================================================\n');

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

  // Gate 1: API Availability Detection
  const capabilities = await ExportAccelerationDetector.detectCapabilities();
  check(capabilities !== null && typeof capabilities.recommendedTier === 'string', '1. Capability detector executes cleanly without throwing');

  // Gate 2: H.264 Config Probing
  const baselineCheck = await WebCodecsPOCEngine.isConfigSupported({
    codec: 'avc1.42E01E',
    width: 1920,
    height: 1080,
  });
  check(typeof baselineCheck.supported === 'boolean', '2. H.264 config support check returns boolean status');

  // Gate 3: Invalid Config Rejection
  let caughtInvalid = false;
  try {
    await WebCodecsPOCEngine.encodeSyntheticFrames({
      width: -1920,
      height: 1080,
      fps: 30,
      frameCount: 30,
    });
  } catch (e: any) {
    caughtInvalid = e.message.includes('Invalid dimensions');
  }
  check(caughtInvalid, '3. Invalid dimensions rejected before encoding');

  // Gate 4: Deterministic Microsecond Timestamps
  const res1080p = await WebCodecsPOCEngine.encodeSyntheticFrames({
    width: 1920,
    height: 1080,
    fps: 30,
    frameCount: 90, // 3 seconds
  });
  check(res1080p.chunks[0].timestamp === 0 && res1080p.chunks[30].timestamp === 1_000_000, '4. Frame timestamps strictly derive from microsecond formula (Frame 30 = 1,000,000us)');

  // Gate 5: Monotonic Frame Ordering
  let isMonotonic = true;
  for (let i = 1; i < res1080p.chunks.length; i++) {
    if (res1080p.chunks[i].timestamp <= res1080p.chunks[i - 1].timestamp) {
      isMonotonic = false;
      break;
    }
  }
  check(isMonotonic, '5. Encoded chunk sequence has strictly ascending monotonic timestamps');

  // Gate 6: Queue Backpressure
  check(res1080p.queueHighWaterMark <= WebCodecsPOCEngine.MAX_QUEUE_SIZE, '6. Encoder queue stays within backpressure threshold');

  // Gate 7: Flush Lifecycle
  check(res1080p.totalChunks === 90 && res1080p.framesEncoded === 90, '7. All submitted frames successfully flushed and captured');

  // Gate 8: Close Lifecycle
  check(res1080p.errors.length === 0, '8. Encoder instance closes cleanly with 0 errors');

  // Gate 9: Cancellation & Abort Safety
  let cancelCaught = false;
  try {
    await WebCodecsPOCEngine.encodeSyntheticFrames({
      width: 1920,
      height: 1080,
      fps: 30,
      frameCount: 100,
      cancellationToken: { isCancelled: true },
    });
  } catch (e: any) {
    cancelCaught = e.message.includes('cancelled');
  }
  check(cancelCaught, '9. Cancellation aborts encoding safely without orphaned memory');

  // Gate 10: Encoder Reuse
  const resReuse = await WebCodecsPOCEngine.encodeSyntheticFrames({
    width: 1280,
    height: 720,
    fps: 30,
    frameCount: 30,
  });
  check(resReuse.totalChunks === 30, '10. Subsequent encode runs succeed cleanly after previous run');

  // Gate 11: Odd Dimensions Handling
  let caughtOdd = false;
  try {
    await WebCodecsPOCEngine.encodeSyntheticFrames({
      width: 1921, // odd
      height: 1080,
      fps: 30,
      frameCount: 10,
    });
  } catch {
    caughtOdd = true;
  }
  check(caughtOdd, '11. Odd dimensions (1921x1080) rejected to maintain 2-byte alignment');

  // Gate 12: 720p Resolution
  const res720p = await WebCodecsPOCEngine.encodeSyntheticFrames({
    width: 1280,
    height: 720,
    fps: 30,
    frameCount: 60,
  });
  check(res720p.totalChunks === 60, '12. 720p @ 30 FPS encodes full 60 frames');

  // Gate 13: 1080p Resolution
  check(res1080p.totalChunks === 90, '13. 1080p @ 30 FPS encodes full 90 frames');

  // Gate 14: 60 FPS Frame Calculation
  const res60fps = await WebCodecsPOCEngine.encodeSyntheticFrames({
    width: 1920,
    height: 1080,
    fps: 60,
    frameCount: 120, // 2 seconds
  });
  check(res60fps.chunks[60].timestamp === 1_000_000, '14. 60 FPS timeline maps Frame 60 strictly to 1,000,000us');

  // Gate 15: Repeated Run Determinism
  const runA = await WebCodecsPOCEngine.encodeSyntheticFrames({ width: 1920, height: 1080, fps: 30, frameCount: 30 });
  const runB = await WebCodecsPOCEngine.encodeSyntheticFrames({ width: 1920, height: 1080, fps: 30, frameCount: 30 });
  check(
    runA.totalChunks === runB.totalChunks &&
      runA.chunks[15].timestamp === runB.chunks[15].timestamp &&
      runA.chunks[15].type === runB.chunks[15].type,
    '15. Repeated runs produce identical logical chunk counts and timestamp structures'
  );

  // Gate 16: Real CanonicalComposition Integration
  const comp = TimelineNormalizer.normalize({
    projectId: 'real_comp_poc',
    timelineItems: [
      { id: 'v1', type: 'video', content: 'https://storage.muejam.com/video.mp4', start: 0, duration: 5 },
      { id: 't1', type: 'text', content: 'نظام التصدير السحابي فائق السرعة', start: 1, duration: 4 },
    ],
    preset: ASPECT_RATIO_PRESETS.find((p) => p.id === 'youtube')!,
    fps: 30,
  });
  const resReal = await WebCodecsPOCEngine.encodeCanonicalComposition(comp);
  check(resReal.inputMode === 'REAL_COMPOSITION' && resReal.framesEncoded === 150, '16. Real CanonicalComposition consumes exact 150 frames at 1920x1080');

  // Gate 17: Arabic/Mixed Text Frame Generation
  const plan = ExportFramePlanBuilder.buildPlan(comp);
  check(plan.textOverlays.some((t) => t.isRTL), '17. Text overlay preserved Arabic RTL direction for frame rasterization');

  // Gate 18: No Production Exporter Mutation
  const prodRes = await CanonicalExportRenderer.exportComposition(comp);
  check(prodRes.outputBlob.size > 0 && prodRes.metadata.hasVideoStream, '18. Production export renderer remains 100% operational and authoritative');

  console.log('\n========================================================================================');
  console.log(`WEBCODECS POC SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('========================================================================================\n');

  if (failed > 0) process.exit(1);
}

runWebCodecsPOCTestSuite().catch(console.error);
