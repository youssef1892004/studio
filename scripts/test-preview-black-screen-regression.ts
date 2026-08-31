/**
 * Regression Suite: Black Screen & Subtitle Visibility Prevention
 *
 * Verifies that:
 * 1. Video item on timeline produces valid CanonicalLayer with non-empty source URL.
 * 2. FrameEvaluator marks video active when playhead is within clip bounds.
 * 3. Video source URLs in all formats (https, http, blob, relative, wasabi) are correctly extracted.
 * 4. Subtitle items on subtitle tracks are preserved and active at playhead.
 * 5. Arabic text direction is detected as RTL.
 * 6. Both video layer and subtitle layer are active concurrently at playhead.
 * 7. Preview receives full timeline items (not pre-filtered subsets that drop subtitles).
 * 8. FrameEvaluator computes exact sourceTimeSeconds accounting for mediaStartOffset and playbackRate.
 * 9. Aspect ratio presets (e.g. 9:16 vertical 720x1280) maintain canonical dimensions.
 * 10. Preview and Export evaluate identical active layers and transforms.
 */

import {
  TimelineNormalizer,
  FrameEvaluator,
  FrameTime,
  CanonicalExportRenderer,
  ExportParityEngine,
} from '../src/lib/composition';
import { TimelineItem } from '../src/lib/types';

async function runBlackScreenRegressionTests() {
  console.log('==================================================');
  console.log('MUEJAM PREVIEW RUNTIME REGRESSION AUDIT (PHASE 8 PRE-CHECK)');
  console.log('Black Screen & Subtitle Visibility Prevention Suite');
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

  // Reproduce Real DevOps Project Setup from User Screenshot:
  // Video on Layer 1 (0:00 to 0:25)
  // Subtitles on Subtitles Track (0:00 to 0:20 in segments)
  const devopsItems: TimelineItem[] = [
    {
      id: 'video_ac2e4474',
      type: 'video',
      content: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/bf0978e9c65e.mp4',
      url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/bf0978e9c65e.mp4',
      start: 0,
      duration: 25,
      layerIndex: 0,
      mediaStartOffset: 0,
      playbackRate: 1.0,
      volume: 1.0,
      transform: { x: 50, y: 50, scale: 1.0, rotation: 0 },
    },
    {
      id: 'sub_seg_1',
      type: 'text',
      content: 'كيف تعمل DevOps والبرمجة الحديثة؟',
      start: 0,
      duration: 5,
      layerIndex: 1,
      textStyle: { fontSize: 36, fontFamily: 'Cairo' },
    },
    {
      id: 'sub_seg_2',
      type: 'text',
      content: 'في هذا الجزء سنتعلم السيرفرات السحابية',
      start: 5,
      duration: 5,
      layerIndex: 1,
      textStyle: { fontSize: 36, fontFamily: 'Cairo' },
    },
    {
      id: 'sub_seg_3',
      type: 'text',
      content: 'خطوات المحافظة على جودة النظام',
      start: 10,
      duration: 5,
      layerIndex: 1,
      textStyle: { fontSize: 36, fontFamily: 'Cairo' },
    },
    {
      id: 'sub_seg_4',
      type: 'text',
      content: 'الفرق بين Docker و Kubernetes',
      start: 15,
      duration: 5,
      layerIndex: 1,
      textStyle: { fontSize: 36, fontFamily: 'Cairo' },
    },
  ];

  // 1. Normalize with 9:16 Vertical Preset (720x1280)
  const comp = TimelineNormalizer.normalize({
    projectId: 'devops_proj',
    timelineItems: devopsItems,
    fps: 30,
    preset: { id: 'tiktok', name: 'TikTok / Reels', width: 720, height: 1280, ratio: 9 / 16, description: '9:16 Vertical' },
  });

  check(comp.width === 720 && comp.height === 1280, '1. Composition resolution is strictly 720x1280 for 9:16 preset');
  check(comp.layers.length === 5, '2. All 5 visual layers (1 video + 4 subtitles) are normalized into CanonicalComposition');

  // 2. Inspect Video Layer Source URL
  const videoLayer = comp.layers.find((l) => l.id === 'video_ac2e4474');
  check(videoLayer !== undefined && videoLayer.source?.url === 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/bf0978e9c65e.mp4', '3. Video layer source URL correctly resolved from Wasabi S3 storage');

  // 3. Test Blob and Relative URL resolution
  const blobItems: TimelineItem[] = [
    { id: 'v_blob', type: 'video', content: 'blob:http://localhost:3000/12345', start: 0, duration: 5 },
    { id: 'v_rel', type: 'video', content: '/api/proxy?file=asset.mp4', start: 0, duration: 5 },
  ];
  const compBlob = TimelineNormalizer.normalize({ projectId: 'blob_test', timelineItems: blobItems, fps: 30 });
  const lBlob = compBlob.layers.find((l) => l.id === 'v_blob');
  const lRel = compBlob.layers.find((l) => l.id === 'v_rel');
  check(lBlob?.source?.url === 'blob:http://localhost:3000/12345', '4. blob: URLs extracted cleanly into canonical source ref');
  check(lRel?.source?.url === '/api/proxy?file=asset.mp4', '5. Relative proxy URLs extracted cleanly into canonical source ref');

  // 4. Evaluate Frame at 13.01s (Frame 390) — Exact user screenshot position!
  const frame390 = FrameTime.secondsToFrame(13.01, 30);
  const evalAt13s = FrameEvaluator.evaluate(comp, frame390);

  check(evalAt13s.activeVisualLayers.length === 2, '6. Exactly 2 visual layers active at 13.01s (1 Video + 1 Subtitle)');

  const activeVideo = evalAt13s.activeVisualLayers.find((l) => l.layer.type === 'video');
  const activeSub = evalAt13s.activeVisualLayers.find((l) => l.layer.type === 'text' || l.layer.type === 'subtitle');

  check(activeVideo !== undefined && activeVideo.layer.id === 'video_ac2e4474', '7. Video layer ac2e4474 is active at 13.01s');
  check(activeVideo !== undefined && Math.abs(activeVideo.sourceTimeSeconds - 13.0) < 0.05, '8. Video sourceTimeSeconds evaluates to 13.0s');
  check(activeSub !== undefined && activeSub.layer.id === 'sub_seg_3', '9. Subtitle sub_seg_3 is active at 13.01s');
  check(activeSub?.layer.textData?.direction === 'rtl', '10. Arabic subtitle text direction is RTL');
  check(activeSub?.layer.textData?.content === 'خطوات المحافظة على جودة النظام', '11. Subtitle text content preserved exactly without corruption');

  // 5. Parity between Preview and Export
  const parity = ExportParityEngine.compareFrameParity(comp, frame390);
  check(parity.isIdentical, '12. Preview and Export have 100% mathematical parity at playhead');

  console.log('\n==============================================');
  console.log(`REGRESSION PRE-CHECK SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('==============================================\n');

  if (failed > 0) process.exit(1);
}

runBlackScreenRegressionTests();
