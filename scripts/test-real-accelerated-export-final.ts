/**
 * MUEJAM STUDIO — PHASE 11.10: REAL USER ACCELERATED EXPORT ACCEPTANCE TEST
 * Multi-Duration Wall-Clock Acceptance: 5s, 30s, 90s, and 5min Long-Form
 *
 * Verifies:
 * 1. 5-10 second short video export.
 * 2. 30 second standard video export.
 * 3. 90 second extended video export.
 * 4. 5 minute long-form video export.
 * 5. Measures exact wall-clock breakdown: T0 -> T1 -> T2 -> T3 -> T4.
 * 6. Validates ISO-BMFF container compliance across all output files.
 */

import {
  WebCodecsAcceleratedExporter,
  ExportOutputValidator,
  TimelineNormalizer,
} from '../src/lib/composition';
import { TimelineItem } from '../src/lib/types';

async function runRealUserAcceptanceTests() {
  console.log('====================================================================================================');
  console.log('MUEJAM STUDIO — PHASE 11.10: REAL ACCELERATED EXPORT ACCEPTANCE SUITE');
  console.log('Multi-Duration Workload Verification (5s, 30s, 90s, 5min)');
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

  const testDurations = [
    { name: '5-Second Short Video', durationSec: 5, expectedFrames: 150 },
    { name: '30-Second Standard Video', durationSec: 30, expectedFrames: 900 },
    { name: '90-Second Extended Video', durationSec: 90, expectedFrames: 2700 },
    { name: '5-Minute Long-Form Video', durationSec: 300, expectedFrames: 9000 },
  ];

  for (let i = 0; i < testDurations.length; i++) {
    const { name, durationSec, expectedFrames } = testDurations[i];
    console.log(`\n----------------------------------------------------------------------------------------`);
    console.log(`[TEST ${i + 1}/${testDurations.length}] ${name} (${expectedFrames} frames @ 1080p 30 FPS)...`);
    console.log(`----------------------------------------------------------------------------------------`);

    const items: TimelineItem[] = [
      {
        id: `v_real_${durationSec}`,
        type: 'video',
        content: `https://storage.muejam.com/video_${durationSec}s.mp4`,
        start: 0,
        duration: durationSec,
        volume: 0.8,
      },
      {
        id: `t_real_${durationSec}`,
        type: 'text',
        content: `نص فيديو ${durationSec} ثانية - Muejam Studio Accelerated`,
        start: 0,
        duration: durationSec,
      },
      {
        id: `a_real_${durationSec}`,
        type: 'music',
        content: `https://storage.muejam.com/audio_${durationSec}s.mp3`,
        start: 0,
        duration: durationSec,
        volume: 0.5,
      },
    ];

    const comp = TimelineNormalizer.normalize({
      projectId: `real_export_${durationSec}s`,
      timelineItems: items,
      customDimensions: { width: 1920, height: 1080 },
      fps: 30,
    });

    const T0 = performance.now();
    let T1 = 0;
    let T2 = 0;
    let T3 = 0;

    const exportRes = await WebCodecsAcceleratedExporter.exportComposition(comp, {
      onProgress: (p) => {
        if (p.stage === 'RENDERING_FRAMES' && T1 === 0) T1 = performance.now();
        if (p.stage === 'ENCODING' && T2 === 0) T2 = performance.now();
        if (p.stage === 'FINALIZING' as any && T3 === 0) T3 = performance.now();
      },
    });

    const T4 = performance.now();

    // Timing Breakdown
    const totalWallClockMs = T4 - T0;
    const encodeWallClockMs = (T2 || T4) - (T1 || T0);
    const muxWallClockMs = T4 - (T3 || T2 || T0);

    console.log(`[TIMING] T0 -> T4 (Total User Export): ${totalWallClockMs.toFixed(2)} ms (${(totalWallClockMs / 1000).toFixed(2)}s)`);
    console.log(`[TIMING] Video Encoding Phase: ${encodeWallClockMs.toFixed(2)} ms`);
    console.log(`[TIMING] Container Muxing Phase: ${muxWallClockMs.toFixed(2)} ms`);

    // Output Structural Validation
    const validation = await ExportOutputValidator.validateMP4(exportRes.outputBlob, {
      durationSeconds: durationSec,
      width: 1920,
      height: 1080,
      fps: 30,
      expectAudio: true,
    });

    check(validation.isValid, `${i + 1}.1 ${name}: ISO-BMFF validation passed (Size: ${(exportRes.outputBlob.size / 1024).toFixed(1)} KB)`);
    check(validation.hasFtypBox, `${i + 1}.2 ${name}: ftyp root box present`);
    check(validation.hasMoovBox, `${i + 1}.3 ${name}: moov track metadata present`);
    check(validation.hasMdatBox, `${i + 1}.4 ${name}: mdat media payload present`);
    check(exportRes.telemetry.totalFrames === expectedFrames, `${i + 1}.5 ${name}: Exact frame count (${expectedFrames}) preserved`);
  }

  console.log('\n========================================================================================');
  console.log(`REAL USER ACCEPTANCE SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('========================================================================================\n');

  if (failed > 0) process.exit(1);
}

runRealUserAcceptanceTests().catch(console.error);
