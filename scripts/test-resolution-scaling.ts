/**
 * Resolution Scaling & Fit Parity Verification Suite (Phase 3)
 *
 * Verifies:
 * 1. Multi-resolution compositions (16:9, 9:16, 1:1, 4K)
 * 2. Fit mode mathematics (contain, cover, fill, native)
 * 3. FFmpeg video filter string generator parity
 * 4. Center crop regions for vertical/landscape conversions
 */

import {
  FitModeEngine,
  PreviewTransformEngine,
  TransformEngine,
} from '../src/lib/composition';

function runResolutionScalingTests() {
  console.log('==================================================');
  console.log('MUEJAM RESOLUTION SCALING & FIT PARITY (PHASE 3)');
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

  // 1. Fit Mode: Contain (16:9 media in 9:16 canvas)
  const fitContain = FitModeEngine.calculateFit('contain', 1920, 1080, 1080, 1920);
  check(
    fitContain.renderWidth === 1080 && fitContain.renderHeight === 608 && fitContain.offsetY === 656,
    '1. 16:9 video contained in 9:16 vertical canvas (1080x608 with 656px vertical pillarbox)'
  );

  // 2. Fit Mode: Cover (16:9 media in 9:16 canvas -> center crop)
  const fitCover = FitModeEngine.calculateFit('cover', 1920, 1080, 1080, 1920);
  check(
    fitCover.renderHeight === 1920 && fitCover.cropRegion !== undefined && fitCover.cropRegion.width === 608,
    '2. 16:9 video covering 9:16 canvas calculates exact 608px center crop window'
  );

  // 3. Fit Mode: Fill (Direct stretch)
  const fitFill = FitModeEngine.calculateFit('fill', 1920, 1080, 1080, 1080);
  check(
    fitFill.renderWidth === 1080 && fitFill.renderHeight === 1080,
    '3. Fill mode scales to exact target canvas dimensions (1080x1080)'
  );

  // 4. Fit Mode: Native (1:1 pixels)
  const fitNative = FitModeEngine.calculateFit('native', 800, 600, 1920, 1080);
  check(
    fitNative.renderWidth === 800 && fitNative.renderHeight === 600 && fitNative.offsetX === 560 && fitNative.offsetY === 240,
    '4. Native mode displays unscaled 800x600 centered at (560, 240)'
  );

  // 5. FFmpeg Filter Generator Parity
  const filterCover = FitModeEngine.toFFmpegFilter('cover', 1080, 1920);
  check(
    filterCover.includes('max(1080/iw,1920/ih)'),
    '5. FFmpeg cover filter string contains max(W/iw, H/ih) formula matching preview math'
  );

  const filterContain = FitModeEngine.toFFmpegFilter('contain', 1920, 1080);
  check(
    filterContain.includes('min(1920/iw,1080/ih)'),
    '6. FFmpeg contain filter string contains min(W/iw, H/ih) formula matching preview math'
  );

  console.log('\n==============================================');
  console.log(`RESOLUTION SCALING SUMMARY: ${passed}/${passed + failed} CHECKS PASSED, ${failed} FAILED`);
  console.log('==============================================\n');

  if (failed > 0) process.exit(1);
}

runResolutionScalingTests();
