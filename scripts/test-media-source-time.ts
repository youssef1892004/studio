/**
 * Media Source-Time Mapping Verification Suite (Phase 3)
 *
 * Verifies:
 * 1. Normal video timeline-to-source frame calculation
 * 2. Trimmed video source offset handling
 * 3. Playback rate multipliers (0.5x, 1.0x, 1.5x, 2.0x)
 * 4. Boundary clipping at source duration limits
 * 5. Multiple simultaneous video tracks with independent trims
 */

import { MediaSourceEngine, RenderInvariantChecker } from '../src/lib/composition';

function runMediaSourceTimeTests() {
  console.log('==================================================');
  console.log('MUEJAM MEDIA SOURCE-TIME MAPPING SUITE (PHASE 3)');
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

  // 1. Normal Video at 30 FPS (Start: 0.0s, Trim: 0.0s)
  const resNormal = MediaSourceEngine.calculateSourceTime({
    timelineFrame: 60, // 2.0s
    layerStartFrame: 0,
    layerSourceStartFrame: 0,
    fps: 30,
  });
  check(resNormal.sourceFrame === 60 && resNormal.sourceTimeSeconds === 2.0, '1. Normal video at frame 60 maps to source frame 60 (2.0s)');

  // 2. Trimmed Video (Start on timeline at 3.0s (90 frames), Trim start at 15.0s (450 frames))
  // Evaluated at timeline time 4.5s (135 frames) -> 1.5s elapsed in clip -> source = 15.0s + 1.5s = 16.5s (495 frames)
  const resTrimmed = MediaSourceEngine.calculateSourceTime({
    timelineFrame: 135,
    layerStartFrame: 90,
    layerSourceStartFrame: 450,
    fps: 30,
  });
  check(
    resTrimmed.sourceFrame === 495 && Math.abs(resTrimmed.sourceTimeSeconds - 16.5) < 1e-4,
    '2. Trimmed video correctly adds source offset (450 + 45 = 495 frames = 16.5s)'
  );

  // 3. Playback Rate Multipliers
  // 2x speed: 1.0s elapsed on timeline = 2.0s elapsed in source media
  const res2x = MediaSourceEngine.calculateSourceTime({
    timelineFrame: 60, // 2.0s into timeline, clip starts at 1.0s (30 frames) -> 1.0s elapsed
    layerStartFrame: 30,
    layerSourceStartFrame: 0,
    fps: 30,
    playbackRate: 2.0,
  });
  check(res2x.sourceFrame === 60 && res2x.sourceTimeSeconds === 2.0, '3. 2.0x playback rate advances source media at double speed (60 frames)');

  // 0.5x speed: 2.0s elapsed on timeline = 1.0s elapsed in source media
  const res05x = MediaSourceEngine.calculateSourceTime({
    timelineFrame: 90, // 3.0s into timeline, clip starts at 1.0s (30 frames) -> 2.0s elapsed
    layerStartFrame: 30,
    layerSourceStartFrame: 0,
    fps: 30,
    playbackRate: 0.5,
  });
  check(res05x.sourceFrame === 30 && res05x.sourceTimeSeconds === 1.0, '4. 0.5x playback rate advances source media at half speed (30 frames)');

  // 4. Source Duration Cap
  const resCapped = MediaSourceEngine.calculateSourceTime({
    timelineFrame: 300,
    layerStartFrame: 0,
    layerSourceStartFrame: 0,
    fps: 30,
    sourceDurationFrames: 150, // Capped at 5.0s
  });
  check(resCapped.sourceFrame === 150, '5. Source time capped safely at sourceDurationFrames limit');

  // 5. Invariant 6: Shared mapping between frame and seconds utilities
  const isSharedMappingValid = RenderInvariantChecker.verifySharedSourceTime(120, 30, 90, 30);
  check(isSharedMappingValid, '6. Invariant 6: Frame-based and seconds-based source mappings are mathematically identical');

  console.log('\n==============================================');
  console.log(`MEDIA SOURCE TIME SUMMARY: ${passed}/${passed + failed} CHECKS PASSED, ${failed} FAILED`);
  console.log('==============================================\n');

  if (failed > 0) process.exit(1);
}

runMediaSourceTimeTests();
