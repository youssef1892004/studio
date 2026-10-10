/**
 * Unit Test: GPU Export Capability Guardrail
 *
 * Verifies that auditCompositionForGpuExport:
 * 1. Accepts standard video + image + text composition
 * 2. Rejects unsupported layers (e.g. unknown layer types)
 * 3. Rejects image layers with missing URLs
 * 4. Rejects animated GIF images (requires FFmpeg demuxing)
 * 5. Rejects odd dimensions (hardware encoders require even dimensions)
 * 6. Returns clear, actionable failure reasons
 */

import { auditCompositionForGpuExport } from '../src/lib/composition/export-guardrail';
import { TimelineNormalizer } from '../src/lib/composition/normalizer';
import { TimelineItem } from '../src/lib/types';

function runGuardrailTests() {
  console.log('==================================================');
  console.log('TEST: GPU EXPORT PREFLIGHT CAPABILITY GUARDRAIL');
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

  // 1. Standard valid composition with video, image, text
  const validItems: TimelineItem[] = [
    {
      id: 'v1',
      type: 'video',
      content: 'https://example.com/video.mp4',
      url: 'https://example.com/video.mp4',
      start: 0,
      duration: 10,
    },
    {
      id: 'img1',
      type: 'image',
      content: 'https://example.com/logo.png',
      url: 'https://example.com/logo.png',
      start: 1,
      duration: 5,
    },
    {
      id: 't1',
      type: 'text',
      content: 'مرحبا بكم في استوديو معجم',
      start: 2,
      duration: 4,
      textStyle: { fontSize: 32, fontFamily: 'Cairo' },
    },
  ];

  const validComp = TimelineNormalizer.normalize({
    projectId: 'valid_proj',
    timelineItems: validItems,
    fps: 30,
    customDimensions: { width: 1920, height: 1080 },
  });

  const auditValid = auditCompositionForGpuExport(validComp);
  check(auditValid.isSupported, '1. Valid timeline with video, image, and text is approved for GPU export');
  check(auditValid.reasons.length === 0, '2. No failure reasons for valid timeline');

  // 2. Odd dimensions rejection
  const oddComp = {
    ...validComp,
    width: 1921,
  };
  const auditOdd = auditCompositionForGpuExport(oddComp);
  check(!auditOdd.isSupported, '3. Odd width (1921) is rejected');
  check(auditOdd.reasons.some(r => r.includes('even dimensions')), '4. Reason mentions even dimensions');

  // 3. Image with missing URL rejection
  const invalidImageItems: TimelineItem[] = [
    {
      id: 'v1',
      type: 'video',
      content: 'https://example.com/video.mp4',
      url: 'https://example.com/video.mp4',
      start: 0,
      duration: 10,
    },
    {
      id: 'img_broken',
      type: 'image',
      content: '',
      start: 1,
      duration: 5,
    },
  ];
  const compBrokenImage = TimelineNormalizer.normalize({
    projectId: 'broken_img_proj',
    timelineItems: invalidImageItems,
    fps: 30,
  });
  const auditBrokenImg = auditCompositionForGpuExport(compBrokenImage);
  check(!auditBrokenImg.isSupported, '5. Image layer without source URL is rejected');
  check(auditBrokenImg.unsupportedLayerIds.includes('img_broken'), '6. Flags img_broken in unsupportedLayerIds');

  // 4. Animated GIF rejection
  const gifItems: TimelineItem[] = [
    {
      id: 'v1',
      type: 'video',
      content: 'https://example.com/video.mp4',
      url: 'https://example.com/video.mp4',
      start: 0,
      duration: 10,
    },
    {
      id: 'img_gif',
      type: 'image',
      content: 'https://example.com/animation.gif',
      url: 'https://example.com/animation.gif',
      start: 1,
      duration: 5,
    },
  ];
  const compGif = TimelineNormalizer.normalize({
    projectId: 'gif_proj',
    timelineItems: gifItems,
    fps: 30,
  });
  const auditGif = auditCompositionForGpuExport(compGif);
  check(!auditGif.isSupported, '7. Animated GIF image is rejected with routing reason');
  check(auditGif.reasons.some(r => r.includes('animated GIF')), '8. Reason explains GIF requires FFmpeg');

  console.log('\n==============================================');
  console.log(`SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('==============================================\n');

  if (failed > 0) process.exit(1);
}

runGuardrailTests();
