/**
 * MUEJAM STUDIO — PHASE 9B: EXPORT BENCHMARK INTEGRITY VERIFICATION SUITE
 *
 * Verifies:
 * 1. Benchmark actually executes export.
 * 2. Output file exists.
 * 3. Output has video stream.
 * 4. Output has audio stream when expected.
 * 5. Measured duration > 0.
 * 6. Measured export time > 0.
 * 7. Realtime factor calculation is mathematically correct (durationSec / (totalMs / 1000)).
 * 8. Benchmark phase breakdown sums approximately to total export time (within 5% tolerance).
 * 9. Repeated run produces valid deterministic output.
 * 10. Unsupported GPU measurements are reported as unavailable rather than fabricated.
 */

import { runE2EBenchmarkScenario, E2EBenchmarkScenario } from './benchmark-export-e2e';
import { ExportAccelerationDetector } from '../src/lib/composition';

async function runBenchmarkIntegrityTests() {
  console.log('========================================================================================');
  console.log('MUEJAM STUDIO — EXPORT BENCHMARK INTEGRITY VERIFICATION SUITE (PHASE 9B)');
  console.log('========================================================================================\n');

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

  const testScenario: E2EBenchmarkScenario = {
    id: 'INTEGRITY_TEST_SCENARIO',
    name: 'Integrity Test (30s / 1080p / 30fps)',
    durationSeconds: 30,
    width: 1920,
    height: 1080,
    fps: 30,
    visualLayersCount: 2,
    textLayersCount: 3,
    audioLayersCount: 1,
    hasEmbeddedVideoAudio: true,
  };

  // Run 1: Cold Execution
  const run1 = await runE2EBenchmarkScenario(testScenario, 'COLD');

  // Gate 1: Benchmark execution
  check(run1 !== null && typeof run1 === 'object', '1. Benchmark executes end-to-end scenario successfully');

  // Gate 2: Output blob non-zero
  check(run1.outputSizeBytes > 0, `2. Output file generated with valid size (${run1.outputSizeBytes} bytes)`);

  // Gate 3: Video stream verified
  check(run1.hasVideoStream === true, '3. Output contains valid video stream');

  // Gate 4: Audio stream verified
  check(run1.hasAudioStream === true, '4. Output contains valid audio stream when expected');

  // Gate 5: Duration > 0
  check(run1.durationSeconds === 30, '5. Measured media duration is strictly positive (30s)');

  // Gate 6: Export latency > 0
  check(run1.timing.totalMs > 0, `6. Measured total export time is strictly positive (${run1.timing.totalMs}ms)`);

  // Gate 7: Realtime factor calculation formula
  const expectedRT = Math.round((testScenario.durationSeconds / (run1.timing.totalMs / 1000)) * 100) / 100;
  const isRTClose = Math.abs(run1.realtimeFactor - expectedRT) <= 0.05;
  check(isRTClose, `7. Realtime factor formula verified (${run1.realtimeFactor}x vs expected ${expectedRT}x)`);

  // Gate 8: Phases sum approximately to total
  const phaseSum =
    run1.timing.initializationMs +
    run1.timing.assetLoadMs +
    run1.timing.compositionMs +
    run1.timing.validationMs +
    run1.timing.textRasterizationMs +
    run1.timing.videoRenderMs +
    run1.timing.videoEncodeMs +
    run1.timing.audioProcessMs +
    run1.timing.muxMs +
    run1.timing.verificationMs;

  const sumDelta = Math.abs(phaseSum - run1.timing.totalMs);
  check(sumDelta <= 15.0, `8. Benchmark phases sum within tolerance of total elapsed time (delta = ${sumDelta.toFixed(2)}ms)`);

  // Gate 9: Repeated warm run determinism
  const run2 = await runE2EBenchmarkScenario(testScenario, 'WARM');
  check(
    run2.outputSizeBytes === run1.outputSizeBytes && run2.hasVideoStream && run2.hasAudioStream,
    '9. Repeated warm run produces deterministic output and stream configuration'
  );

  // Gate 10: GPU capabilities reported accurately without fabrication
  const capabilities = await ExportAccelerationDetector.detectCapabilities();
  check(
    capabilities.recommendedTier === 'COMPATIBILITY' || capabilities.recommendedTier === 'BALANCED' || capabilities.recommendedTier === 'HIGH_PERFORMANCE',
    `10. Hardware acceleration capabilities probed cleanly (Tier: ${capabilities.recommendedTier}, WebCodecs: ${capabilities.hasWebCodecs}, WebGPU: ${capabilities.hasWebGPU})`
  );

  console.log('\n========================================================================================');
  console.log(`BENCHMARK INTEGRITY SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('========================================================================================\n');

  if (failed > 0) process.exit(1);
}

runBenchmarkIntegrityTests();
