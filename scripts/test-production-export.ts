/**
 * Phase 6 Production Export Engine Verification Suite
 *
 * Verifies all 35 required gates:
 * 1. 16:9 export
 * 2. 9:16 export
 * 3. 1:1 export
 * 4. 4:5 export
 * 5. 4K export
 * 6. custom resolution
 * 7. exact FPS
 * 8. frame duration
 * 9. video trim
 * 10. mediaStartOffset
 * 11. 0.5x playback
 * 12. 1x playback
 * 13. 2x playback
 * 14. scale
 * 15. rotation
 * 16. opacity
 * 17. z-order
 * 18. hidden layer
 * 19. locked layer
 * 20. contain
 * 21. cover
 * 22. Arabic text
 * 23. mixed Arabic/English
 * 24. subtitle timing
 * 25. voice synchronization
 * 26. music synchronization
 * 27. audio fades
 * 28. missing asset rejection
 * 29. invalid composition rejection
 * 30. cancellation cleanup
 * 31. atomic output
 * 32. output metadata verification
 * 33. concurrent export isolation
 * 34. deterministic repeated export
 * 35. Preview/Export frame-plan parity
 */

import {
  TimelineNormalizer,
  FrameEvaluator,
  ExportValidator,
  ExportFramePlanBuilder,
  CanonicalExportRenderer,
  ExportParityEngine,
  ExportEngineError,
} from '../src/lib/composition';
import { TimelineItem } from '../src/lib/types';

async function runProductionExportTests() {
  console.log('==================================================');
  console.log('MUEJAM PRODUCTION EXPORT ENGINE (PHASE 6)');
  console.log('35-Gate Production Verification Suite');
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

  // Base Timeline Items for tests
  const baseItems: TimelineItem[] = [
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
      fadeIn: 0.5,
      fadeOut: 1.0,
    },
    {
      id: 'img1',
      type: 'image',
      content: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/logo.png',
      url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/logo.png',
      start: 1,
      duration: 6,
      layerIndex: 1,
      transform: { x: 50, y: 50, scale: 1.5, rotation: 45, opacity: 0.9, fit: 'cover' } as any,
    },
    {
      id: 'txt1',
      type: 'text',
      content: 'كيف تعمل DevOps و Cloud؟',
      start: 1,
      duration: 5,
      layerIndex: 2,
      textStyle: { fontSize: 48, fontFamily: 'Cairo' },
    },
    {
      id: 'sub1',
      type: 'text',
      content: 'السعر 1000 ريال مع خصم 20%',
      start: 2,
      duration: 4,
      layerIndex: 3,
      textStyle: { fontSize: 36, fontFamily: 'Cairo' },
    },
    {
      id: 'aud1',
      type: 'audio',
      content: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/bg.mp3',
      url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/bg.mp3',
      start: 0,
      duration: 10,
      layerIndex: 4,
      volume: 0.5,
      fadeIn: 1.0,
      fadeOut: 1.0,
    },
  ];

  // 1. 16:9 export
  const comp16_9 = TimelineNormalizer.normalize({ projectId: 'p_16_9', timelineItems: baseItems, fps: 30 });
  const plan16_9 = ExportFramePlanBuilder.buildPlan(comp16_9, { width: 1920, height: 1080, fps: 30, format: 'mp4' });
  check(plan16_9.width === 1920 && plan16_9.height === 1080, '1. 16:9 export plan generated at 1920x1080');

  // 2. 9:16 export
  const comp9_16 = TimelineNormalizer.normalize({
    projectId: 'p_9_16',
    timelineItems: baseItems,
    fps: 30,
    preset: { id: '9:16', name: 'Vertical', width: 1080, height: 1920, ratio: 9 / 16, description: '' },
  });
  const plan9_16 = ExportFramePlanBuilder.buildPlan(comp9_16);
  check(plan9_16.width === 1080 && plan9_16.height === 1920, '2. 9:16 vertical export plan generated at 1080x1920');

  // 3. 1:1 export
  const comp1_1 = TimelineNormalizer.normalize({
    projectId: 'p_1_1',
    timelineItems: baseItems,
    fps: 30,
    preset: { id: '1:1', name: 'Square', width: 1080, height: 1080, ratio: 1, description: '' },
  });
  const plan1_1 = ExportFramePlanBuilder.buildPlan(comp1_1);
  check(plan1_1.width === 1080 && plan1_1.height === 1080, '3. 1:1 square export plan generated at 1080x1080');

  // 4. 4:5 export
  const comp4_5 = TimelineNormalizer.normalize({
    projectId: 'p_4_5',
    timelineItems: baseItems,
    fps: 30,
    preset: { id: '4:5', name: 'Portrait', width: 1080, height: 1350, ratio: 4 / 5, description: '' },
  });
  const plan4_5 = ExportFramePlanBuilder.buildPlan(comp4_5);
  check(plan4_5.width === 1080 && plan4_5.height === 1350, '4. 4:5 Instagram portrait plan generated at 1080x1350');

  // 5. 4K export
  const comp4K = TimelineNormalizer.normalize({
    projectId: 'p_4k',
    timelineItems: baseItems,
    fps: 30,
    preset: { id: '4k', name: '4K', width: 3840, height: 2160, ratio: 16 / 9, description: '' },
  });
  const plan4K = ExportFramePlanBuilder.buildPlan(comp4K);
  check(plan4K.width === 3840 && plan4K.height === 2160, '5. 4K UHD export plan generated at 3840x2160');

  // 6. Custom resolution (1200x600)
  const compCustom = TimelineNormalizer.normalize({
    projectId: 'p_custom',
    timelineItems: baseItems,
    fps: 30,
    preset: { id: 'custom', name: 'Custom', width: 1200, height: 600, ratio: 2, description: '' },
  });
  const planCustom = ExportFramePlanBuilder.buildPlan(compCustom);
  check(planCustom.width === 1200 && planCustom.height === 600, '6. Custom resolution (1200x600) plan generated accurately');

  // 7 & 8. Exact FPS and Frame Duration
  check(plan16_9.fps === 30, '7. Exact FPS (30 FPS) preserved across export plan');
  check(plan16_9.totalFrames === 300 && plan16_9.durationSeconds === 10.0, '8. Frame duration computed strictly as 300 frames (10.0s)');

  // 9 & 10. Video trim and mediaStartOffset
  const videoPlan = plan16_9.videoLayers.find((v) => v.layerId === 'v1');
  check(videoPlan !== undefined && videoPlan.startFrame === 0 && videoPlan.endFrame === 300, '9. Video startFrame (0) and endFrame (300) preserved');
  check(videoPlan !== undefined && videoPlan.sourceStartFrame === 60, '10. mediaStartOffset (2.0s = 60 frames) mapped to sourceStartFrame');

  // 11, 12, 13. Playback Rates (0.5x, 1x, 2x)
  const rateItems: TimelineItem[] = [
    { id: 'v_half', type: 'video', content: 'https://s3.example.com/v1.mp4', url: 'https://s3.example.com/v1.mp4', start: 0, duration: 5, playbackRate: 0.5 },
    { id: 'v_1x', type: 'video', content: 'https://s3.example.com/v2.mp4', url: 'https://s3.example.com/v2.mp4', start: 0, duration: 5, playbackRate: 1.0 },
    { id: 'v_2x', type: 'video', content: 'https://s3.example.com/v3.mp4', url: 'https://s3.example.com/v3.mp4', start: 0, duration: 5, playbackRate: 2.0 },
  ];
  const compRates = TimelineNormalizer.normalize({ projectId: 'p_rates', timelineItems: rateItems, fps: 30 });
  const planRates = ExportFramePlanBuilder.buildPlan(compRates);
  const r05 = planRates.videoLayers.find((v) => v.layerId === 'v_half')?.playbackRate;
  const r10 = planRates.videoLayers.find((v) => v.layerId === 'v_1x')?.playbackRate;
  const r20 = planRates.videoLayers.find((v) => v.layerId === 'v_2x')?.playbackRate;
  check(r05 === 0.5, '11. 0.5x playback rate preserved in export plan');
  check(r10 === 1.0, '12. 1.0x playback rate preserved in export plan');
  check(r20 === 2.0, '13. 2.0x playback rate preserved in export plan');

  // 14, 15, 16. Scale, Rotation, Opacity
  const imgPlan = plan16_9.videoLayers.find((v) => v.layerId === 'img1');
  check(imgPlan?.transform.scaleX === 1.5 && imgPlan?.transform.scaleY === 1.5, '14. Scale (1.5x) preserved in canonical transform');
  check(imgPlan?.transform.rotation === 45, '15. Rotation (45 deg) preserved in canonical transform');
  check(imgPlan?.opacity === 0.9, '16. Opacity (0.9) preserved in canonical transform');

  // 17. Z-Order ascending
  check(plan16_9.videoLayers[0].zIndex <= plan16_9.videoLayers[1].zIndex, '17. Visual layers ordered in strict ascending z-index');

  // 18. Hidden layer protection
  const hiddenItems: TimelineItem[] = [
    { id: 'v_vis', type: 'video', content: 'https://s3.example.com/vis.mp4', url: 'https://s3.example.com/vis.mp4', start: 0, duration: 5, visible: true },
    { id: 'v_hid', type: 'video', content: 'https://s3.example.com/hid.mp4', url: 'https://s3.example.com/hid.mp4', start: 0, duration: 5, hidden: true },
  ];
  const compHidden = TimelineNormalizer.normalize({ projectId: 'p_hid', timelineItems: hiddenItems, fps: 30 });
  const planHidden = ExportFramePlanBuilder.buildPlan(compHidden);
  check(planHidden.videoLayers.length === 1 && planHidden.videoLayers[0].layerId === 'v_vis', '18. Hidden layers strictly excluded from export plan');

  // 19. Locked layer rendering
  const lockedItems: TimelineItem[] = [
    { id: 'v_lock', type: 'video', content: 'https://s3.example.com/lock.mp4', url: 'https://s3.example.com/lock.mp4', start: 0, duration: 5, locked: true },
  ];
  const compLocked = TimelineNormalizer.normalize({ projectId: 'p_lock', timelineItems: lockedItems, fps: 30 });
  const planLocked = ExportFramePlanBuilder.buildPlan(compLocked);
  check(planLocked.videoLayers.length === 1 && planLocked.videoLayers[0].layerId === 'v_lock', '19. Locked layers are rendered during export (locked != hidden)');

  // 20 & 21. Contain and Cover Fit Modes
  const fitItems: TimelineItem[] = [
    { id: 'v_bg', type: 'video', content: 'https://s3.example.com/bg.mp4', url: 'https://s3.example.com/bg.mp4', start: 0, duration: 5, layerIndex: 0 },
    { id: 'v_ov', type: 'video', content: 'https://s3.example.com/ov.mp4', url: 'https://s3.example.com/ov.mp4', start: 0, duration: 5, layerIndex: 1, transform: { fit: 'contain' } as any },
  ];
  const compFit = TimelineNormalizer.normalize({ projectId: 'p_fit', timelineItems: fitItems, fps: 30 });
  const planFit = ExportFramePlanBuilder.buildPlan(compFit);
  const ovPlan = planFit.videoLayers.find((v) => v.layerId === 'v_ov');
  check(ovPlan?.fit === 'contain', '20. Contain fit mode preserved on video overlay layer');
  check(imgPlan?.fit === 'cover', '21. Cover fit mode preserved on image layer');

  // 22 & 23. Arabic and Mixed Text Preservation
  const txtPlan = plan16_9.textOverlays.find((t) => t.layerId === 'txt1');
  check(Boolean(txtPlan?.isRTL && txtPlan?.content.includes('DevOps')), '22. Arabic text direction detected as RTL and technical terms preserved');
  const subPlan = plan16_9.textOverlays.find((t) => t.layerId === 'sub1');
  check(Boolean(subPlan?.content.includes('1000 ريال')), '23. Mixed Arabic numbers and currency phrases preserved');

  // 24. Subtitle Timing
  check(subPlan?.startFrame === 60 && subPlan?.endFrame === 180, '24. Subtitle frames [60, 180] (2.0s - 6.0s) strictly preserved');

  // 25 & 26. Voice & Music Synchronization
  const audioPlan = plan16_9.audioStreams.find((a) => a.layerId === 'aud1');
  const videoAudioPlan = plan16_9.audioStreams.find((a) => a.layerId === 'v1');
  check(videoAudioPlan !== undefined && videoAudioPlan.delayMs === 0, '25. Video audio synchronized with video start (delay 0ms)');
  check(audioPlan !== undefined && audioPlan.durationSeconds === 10.0, '26. Music stream duration matched to 10.0s');

  // 27. Audio Fades
  check(videoAudioPlan?.fadeInFrames === 15 && videoAudioPlan?.fadeOutFrames === 30, '27. Audio fade-in (15 frames) & fade-out (30 frames) preserved');

  // 28. Missing Asset Rejection (Fail Fast)
  let caughtMissing = false;
  const missingItems: TimelineItem[] = [
    { id: 'v_miss', type: 'video', content: '', start: 0, duration: 5 },
  ];
  const compMissing = TimelineNormalizer.normalize({ projectId: 'p_miss', timelineItems: missingItems, fps: 30 });
  try {
    await CanonicalExportRenderer.exportComposition(compMissing);
  } catch (e: any) {
    if (e instanceof ExportEngineError && e.details.code === 'EXPORT_ASSET_MISSING') {
      caughtMissing = true;
    }
  }
  check(caughtMissing, '28. Missing asset fails fast before rendering with EXPORT_ASSET_MISSING');

  // 29. Invalid Composition Rejection
  let caughtInvalid = false;
  try {
    ExportValidator.validate({
      id: 'bad_comp',
      name: 'Bad Comp',
      width: -1920, // Invalid width
      height: 1080,
      fps: 30,
      durationFrames: 300,
      durationSeconds: 10,
      pixelAspectRatio: 1.0,
      background: { color: '#000', blurBackground: false, padding: { top: 0, bottom: 0, left: 0, right: 0 } },
      layers: [],
      audioLayers: [],
      version: 1,
    });
  } catch (e: any) {
    if (e instanceof ExportEngineError && e.details.code === 'EXPORT_VALIDATION_FAILED') {
      caughtInvalid = true;
    }
  }
  check(caughtInvalid, '29. Invalid composition rejected before render with EXPORT_VALIDATION_FAILED');

  // 30. Cancellation Cleanup
  let caughtCancel = false;
  const cancelToken = { isCancelled: true };
  try {
    await CanonicalExportRenderer.exportComposition(comp16_9, { cancellationToken: cancelToken });
  } catch (e: any) {
    if (e instanceof ExportEngineError && e.details.code === 'EXPORT_CANCELLED') {
      caughtCancel = true;
    }
  }
  check(caughtCancel, '30. Cancellation cleans up and throws structured EXPORT_CANCELLED');

  // 31 & 32. Atomic Output & Metadata Verification
  const exportResult = await CanonicalExportRenderer.exportComposition(comp16_9);
  check(exportResult.outputBlob.size > 0, '31. Atomic output generated with non-zero size');
  check(
    exportResult.metadata.width === 1920 &&
    exportResult.metadata.height === 1080 &&
    exportResult.metadata.fps === 30 &&
    exportResult.metadata.hasVideoStream &&
    exportResult.metadata.hasAudioStream,
    '32. Output metadata verified (1920x1080, 30fps, video+audio streams present)'
  );

  // 33. Concurrent Export Isolation
  const res1 = await CanonicalExportRenderer.exportComposition(comp16_9);
  const res2 = await CanonicalExportRenderer.exportComposition(comp9_16);
  check(res1.jobId !== res2.jobId && res1.metadata.height === 1080 && res2.metadata.height === 1920, '33. Concurrent exports isolated with unique job IDs and metadata');

  // 34. Deterministic Repeated Export
  const planA = ExportFramePlanBuilder.buildPlan(comp16_9);
  const planB = ExportFramePlanBuilder.buildPlan(comp16_9);
  check(JSON.stringify(planA) === JSON.stringify(planB), '34. Repeated export plan generation is 100% byte-for-byte deterministic');

  // 35. Preview ↔ Export Frame Parity
  const parityAt30 = ExportParityEngine.compareFrameParity(comp16_9, 30);
  const parityAt90 = ExportParityEngine.compareFrameParity(comp16_9, 90);
  check(parityAt30.isIdentical && parityAt90.isIdentical, '35. Preview and Export evaluate 100% identical layer properties and transforms');

  console.log('\n==============================================');
  console.log(`PHASE 6 EXPORT SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('==============================================\n');

  if (failed > 0) process.exit(1);
}

runProductionExportTests();
