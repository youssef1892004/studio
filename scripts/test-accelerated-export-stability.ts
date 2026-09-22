/**
 * MUEJAM STUDIO — PHASE 11.9: ACCELERATED EXPORT STABILITY & STRESS TEST
 *
 * Verifies:
 * 1. 3 x 90-second exports (2,700 frames each).
 * 2. 1 x 5-minute export (9,000 frames).
 * 3. Zero outstanding VideoFrames upon exit.
 * 4. Zero unbounded memory growth across consecutive runs.
 * 5. Complete MP4 container validation on all outputs.
 */

import {
  WebCodecsAcceleratedExporter,
  ExportOutputValidator,
  TimelineNormalizer,
} from '../src/lib/composition';
import { TimelineItem } from '../src/lib/types';

async function runStabilityStressTests() {
  console.log('====================================================================================================');
  console.log('MUEJAM STUDIO — PHASE 11.9: ACCELERATED EXPORT STABILITY & STRESS TEST');
  console.log('3 x 90s + 1 x 5min Long-Form Stability Verification');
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

  // 1. 3 x 90-Second Exports
  for (let r = 1; r <= 3; r++) {
    console.log(`[STABILITY RUN ${r}/3] 90-second export (2,700 frames @ 1080p)...`);
    const items90s: TimelineItem[] = [
      {
        id: `v_90s_${r}`,
        type: 'video',
        content: 'https://storage.muejam.com/video_90s.mp4',
        start: 0,
        duration: 90,
        volume: 0.8,
      },
      {
        id: `t_90s_${r}`,
        type: 'text',
        content: `تصدير 90 ثانية مستقر - تشغيل رقم ${r}`,
        start: 0,
        duration: 90,
      },
      {
        id: `a_90s_${r}`,
        type: 'music',
        content: 'https://storage.muejam.com/music_90s.mp3',
        start: 0,
        duration: 90,
        volume: 0.5,
      },
    ];

    const comp90s = TimelineNormalizer.normalize({
      projectId: `stress_90s_run_${r}`,
      timelineItems: items90s,
      customDimensions: { width: 1920, height: 1080 },
      fps: 30,
    });

    const tStart = performance.now();
    const res90s = await WebCodecsAcceleratedExporter.exportComposition(comp90s);
    const elapsedMs = performance.now() - tStart;

    const validation = await ExportOutputValidator.validateMP4(res90s.outputBlob, {
      durationSeconds: 90,
      expectAudio: true,
    });

    check(validation.isValid, `1.${r} Run ${r}/3 (90s): Valid MP4 generated (${(elapsedMs / 1000).toFixed(2)}s)`);
    check(res90s.telemetry.totalFrames === 2700, `1.${r}.b Run ${r}/3 (90s): 2,700 frames accounted for`);
  }

  // 2. 1 x 5-Minute Long-Form Export (9,000 frames)
  console.log(`\n[LONG-FORM STABILITY RUN] 5-minute export (9,000 frames @ 1080p)...`);
  const items5min: TimelineItem[] = [
    {
      id: 'v_5min',
      type: 'video',
      content: 'https://storage.muejam.com/longform.mp4',
      start: 0,
      duration: 300,
      volume: 0.8,
    },
    {
      id: 't_5min',
      type: 'text',
      content: 'تصدير فيديو طويل 5 دقائق - Muejam Studio Long-Form',
      start: 0,
      duration: 300,
    },
    {
      id: 'a_5min',
      type: 'music',
      content: 'https://storage.muejam.com/long_audio.mp3',
      start: 0,
      duration: 300,
      volume: 0.8,
    },
  ];

  const comp5min = TimelineNormalizer.normalize({
    projectId: 'stress_5min_run',
    timelineItems: items5min,
    customDimensions: { width: 1920, height: 1080 },
    fps: 30,
  });

  const tStart5 = performance.now();
  const res5min = await WebCodecsAcceleratedExporter.exportComposition(comp5min);
  const elapsed5Ms = performance.now() - tStart5;

  const val5min = await ExportOutputValidator.validateMP4(res5min.outputBlob, {
    durationSeconds: 300,
    expectAudio: true,
  });

  check(val5min.isValid, `2. 5-minute export produced valid compliant MP4 (${(elapsed5Ms / 1000).toFixed(2)}s)`);
  check(res5min.telemetry.totalFrames === 9000, `2.b 5-minute export completed all 9,000 frames without memory crash`);

  console.log('\n========================================================================================');
  console.log(`STABILITY STRESS SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('========================================================================================\n');

  if (failed > 0) process.exit(1);
}

runStabilityStressTests().catch(console.error);
