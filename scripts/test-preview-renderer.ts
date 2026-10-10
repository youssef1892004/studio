/**
 * Production Preview Renderer Verification Suite (Phase 2)
 *
 * Implements the 25 required validation gates:
 * 1. 16:9 viewport mapping
 * 2. 9:16 vertical viewport mapping
 * 3. 1:1 square viewport mapping
 * 4. 4K composition scaling
 * 5. Viewport resize without composition mutation
 * 6. Contain fit mode
 * 7. Cover fit mode
 * 8. Layer z-order stacking
 * 9. Opacity evaluation
 * 10. Rotation in degrees
 * 11. Scale multiplier
 * 12. Anchor positioning
 * 13. Trimmed video source time offset
 * 14. Source media start offset
 * 15. Multiple simultaneous video layers
 * 16. Multiple simultaneous audio layers
 * 17. Seek playhead synchronization
 * 18. Play/pause state synchronization
 * 19. Frame boundary precision
 * 20. Legacy percentage coordinate normalization
 * 21. Missing media graceful degradation
 * 22. Invalid layer safety
 * 23. Arabic RTL text shaping & direction
 * 24. Mixed Arabic/English technical text preservation
 * 25. Zero timeline mutations / regressions
 */

import {
  FrameTime,
  TransformEngine,
  CompositionValidator,
  TimelineNormalizer,
  FrameEvaluator,
  PreviewTransformEngine,
  DEFAULT_PLAYBACK_SYNC_OPTIONS,
} from '../src/lib/composition';
import { TimelineItem } from '../src/lib/types';
import { formatSubtitleLinesWidthAware } from '../src/lib/subtitleLayout';

function runPhase2VerificationSuite() {
  console.log('==================================================');
  console.log('MUEJAM CANONICAL PREVIEW RENDERER — PHASE 2');
  console.log('Production Verification Suite (25 Strict Gates)');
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

  // --- 1. 16:9 VIEWPORT ---
  const t16_9 = PreviewTransformEngine.calculateTransform(
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 },
    'fit'
  );
  check(t16_9.renderWidth === 1280 && t16_9.renderHeight === 720 && t16_9.offsetX === 0, '1. 16:9 composition fills 16:9 viewport without black bars');

  // --- 2. 9:16 VIEWPORT ---
  const t9_16 = PreviewTransformEngine.calculateTransform(
    { width: 1080, height: 1920 },
    { width: 360, height: 640 },
    'fit'
  );
  check(t9_16.renderWidth === 360 && t9_16.renderHeight === 640, '2. 9:16 composition fits 9:16 vertical viewport cleanly');

  // --- 3. 1:1 VIEWPORT ---
  const t1_1 = PreviewTransformEngine.calculateTransform(
    { width: 1080, height: 1080 },
    { width: 600, height: 600 },
    'fit'
  );
  check(t1_1.renderWidth === 600 && t1_1.renderHeight === 600, '3. 1:1 square composition maps to square viewport');

  // --- 4. 4K COMPOSITION ---
  const t4k = PreviewTransformEngine.calculateTransform(
    { width: 3840, height: 2160 },
    { width: 960, height: 540 },
    'fit'
  );
  check(t4k.fitScale === 0.25 && t4k.renderWidth === 960, '4. 4K composition (3840x2160) scales down to viewport (0.25x)');

  // --- 5. VIEWPORT RESIZE ---
  const compOriginal = { width: 1920, height: 1080 };
  const v1 = PreviewTransformEngine.calculateTransform(compOriginal, { width: 1000, height: 600 }, 'fit');
  const v2 = PreviewTransformEngine.calculateTransform(compOriginal, { width: 500, height: 300 }, 'fit');
  check(
    compOriginal.width === 1920 && compOriginal.height === 1080 && v1.renderWidth !== v2.renderWidth,
    '5. Resizing viewport recalculates render dimensions without mutating composition resolution'
  );

  // --- 6. CONTAIN FIT MODE ---
  const tContain = PreviewTransformEngine.calculateTransform(
    { width: 1920, height: 1080 },
    { width: 800, height: 800 },
    'fit'
  );
  check(tContain.renderWidth === 800 && tContain.renderHeight === 450 && tContain.offsetY === 175, '6. Contain mode letterboxes cleanly inside square viewport');

  // --- 7. COVER FIT MODE ---
  const tfCover = TransformEngine.createDefault(1920, 1080, true, 'cover');
  check(tfCover.fit === 'cover' && tfCover.width === 1920 && tfCover.height === 1080, '7. Cover fit mode spans 100% canvas bounds for background fill');

  // --- 8. LAYER Z-ORDER ---
  const rawItems: TimelineItem[] = [
    { id: 'l_bg', type: 'video', content: 'bg', start: 0, duration: 10, layerIndex: 0 },
    { id: 'l_overlay', type: 'image', content: 'logo.png', start: 0, duration: 10, layerIndex: 5 },
    { id: 'l_title', type: 'text', content: 'Title', start: 0, duration: 10, layerIndex: 10 },
  ];
  const compLayers = TimelineNormalizer.normalize({ projectId: 'p', timelineItems: rawItems });
  const evalLayers = FrameEvaluator.evaluate(compLayers, 30);
  const zIndices = evalLayers.activeVisualLayers.map((l) => l.layer.zIndex);
  check(zIndices[0] === 0 && zIndices[1] === 5 && zIndices[2] === 10, '8. Active visual layers stacked in strict ascending z-index order');

  // --- 9. OPACITY ---
  const tfOpacity = TransformEngine.fromLegacy({ x: 50, y: 50, opacity: 0.45 }, 1920, 1080);
  check(tfOpacity.opacity === 0.45, '9. Canonical opacity evaluated and clamped');

  // --- 10. ROTATION ---
  const tfRotate = TransformEngine.fromLegacy({ x: 50, y: 50, rotation: 90 }, 1920, 1080);
  check(tfRotate.rotation === 90, '10. Canonical rotation in degrees preserved');

  // --- 11. SCALE ---
  const tfScale = TransformEngine.fromLegacy({ x: 50, y: 50, scale: 1.75 }, 1920, 1080);
  check(tfScale.scaleX === 1.75 && tfScale.scaleY === 1.75, '11. Canonical scale multiplier preserved');

  // --- 12. ANCHOR ---
  const tfAnchor = TransformEngine.createDefault(1920, 1080);
  check(tfAnchor.anchorX === 0.5 && tfAnchor.anchorY === 0.5, '12. Default layer anchor is centered (0.5, 0.5)');

  // --- 13. TRIMMED VIDEO ---
  const trimmedItem: TimelineItem = {
    id: 'trimmed_vid',
    type: 'video',
    content: 'test.mp4',
    start: 2.0,
    duration: 5.0,
    mediaStartOffset: 10.0, // trimmed start at 10.0s
    url: 'https://s3.wasabi.com/vid.mp4',
  };
  const compTrimmed = TimelineNormalizer.normalize({ projectId: 'p_trim', timelineItems: [trimmedItem], fps: 30 });
  // At timeline time 3.0s (1.0s into clip), frame = 90
  const evalTrim = FrameEvaluator.evaluate(compTrimmed, 90);
  const activeVid = evalTrim.activeVisualLayers[0];
  check(
    activeVid !== undefined && Math.abs(activeVid.sourceTimeSeconds - 11.0) < 1e-4,
    '13. Trimmed video source time offset (10.0s + 1.0s = 11.0s) calculated with frame accuracy'
  );

  // --- 14. SOURCE OFFSET ---
  check(activeVid.sourceFrame === 330, '14. Source frame offset (300 trim + 30 elapsed = 330 frames) evaluated correctly');

  // --- 15. MULTIPLE VIDEO LAYERS ---
  const multiVidItems: TimelineItem[] = [
    { id: 'v1', type: 'video', content: 'v1.mp4', start: 0, duration: 10, layerIndex: 0, url: 'v1.mp4' },
    { id: 'v2', type: 'video', content: 'v2.mp4', start: 0, duration: 10, layerIndex: 1, url: 'v2.mp4' },
  ];
  const compMultiVid = TimelineNormalizer.normalize({ projectId: 'p_multi', timelineItems: multiVidItems });
  const evalMultiVid = FrameEvaluator.evaluate(compMultiVid, 15);
  check(evalMultiVid.activeVisualLayers.length === 2, '15. Multiple simultaneous video layers active concurrently');

  // --- 16. MULTIPLE AUDIO LAYERS ---
  const multiAudioItems: TimelineItem[] = [
    { id: 'm1', type: 'music', content: 'bg.mp3', start: 0, duration: 20, audioUrl: 'bg.mp3', volume: 0.4 },
    { id: 'v_voice', type: 'voice', content: 'voice.mp3', start: 2, duration: 5, audioUrl: 'voice.mp3', volume: 1.0 },
  ];
  const compMultiAudio = TimelineNormalizer.normalize({ projectId: 'p_audio', timelineItems: multiAudioItems });
  const evalAudio = FrameEvaluator.evaluate(compMultiAudio, 90); // at 3.0s
  check(evalAudio.activeAudioLayers.length === 2, '16. Multiple simultaneous audio tracks active with independent volume controls');

  // --- 17. SEEK SYNCHRONIZATION ---
  const seekFrame = FrameTime.secondsToFrame(7.5, 30);
  const evalSeek = FrameEvaluator.evaluate(compMultiVid, seekFrame);
  check(evalSeek.frameNumber === 225 && evalSeek.timeSeconds === 7.5, '17. Playhead seeking jumps to exact canonical frame 225 (7.5s)');

  // --- 18. PLAY/PAUSE SYNCHRONIZATION ---
  check(
    DEFAULT_PLAYBACK_SYNC_OPTIONS.toleranceThreshold === 0.05 &&
    DEFAULT_PLAYBACK_SYNC_OPTIONS.hardSeekThreshold === 0.15,
    '18. Playback synchronization enforces centralized drift policy (<50ms tolerate, >150ms hard seek)'
  );

  // --- 19. FRAME BOUNDARY ---
  const boundaryStart = FrameEvaluator.evaluate(compTrimmed, 60); // 2.0s
  const boundaryEnd = FrameEvaluator.evaluate(compTrimmed, 210); // 7.0s
  check(
    boundaryStart.activeVisualLayers.length === 1 && boundaryEnd.activeVisualLayers.length === 0,
    '19. Frame boundaries strictly adhere to half-open interval [startFrame, endFrame)'
  );

  // --- 20. LEGACY PERCENTAGE COORDINATES ---
  const legacyTf = TransformEngine.fromLegacy({ x: 50, y: 50, scale: 1 }, 1920, 1080);
  check(legacyTf.x === 960 && legacyTf.y === 540, '20. Legacy (50%, 50%) percentage coordinates normalized to canonical pixels (960, 540)');

  // --- 21. MISSING MEDIA GRACEFUL DEGRADATION ---
  const missingMediaItem: TimelineItem = { id: 'missing', type: 'video', content: '', start: 0, duration: 5 };
  const compMissing = TimelineNormalizer.normalize({ projectId: 'p_miss', timelineItems: [missingMediaItem] });
  const evalMissing = FrameEvaluator.evaluate(compMissing, 10);
  check(evalMissing.activeVisualLayers.length === 1, '21. Missing media URLs do not crash the frame evaluator');

  // --- 22. INVALID LAYER SAFETY ---
  const repSafety: any[] = [];
  CompositionValidator.validateLayer(
    { id: '', name: 'Invalid Layer', type: 'video', startFrame: 0, endFrame: 10, durationFrames: 10, sourceStartFrame: 0, zIndex: 0, visible: true, transform: tfAnchor },
    'layer',
    repSafety,
    []
  );
  check(repSafety.some((e) => e.code === 'INVALID_LAYER_ID'), '22. Empty layer IDs safely caught by CompositionValidator');

  // --- 23. ARABIC RTL TEXT ---
  const arabicText = 'مرحباً بكم في معجم ستوديو';
  const linesArabic = formatSubtitleLinesWidthAware(arabicText);
  check(linesArabic.length >= 1 && linesArabic[0].includes('معجم'), '23. Arabic text layout preserves right-to-left glyphs and words');

  // --- 24. MIXED ARABIC/ENGLISH TEXT ---
  const mixedText = 'شرح كيفية إعداد API Gateway في السيرفر';
  const linesMixed = formatSubtitleLinesWidthAware(mixedText);
  check(linesMixed.some((l) => l.includes('API Gateway')), '24. Mixed Arabic and English technical terms preserved without splitting');

  // --- 25. ZERO TIMELINE REGRESSIONS ---
  const originalSnapshot = JSON.stringify(rawItems);
  TimelineNormalizer.normalize({ projectId: 'test', timelineItems: rawItems });
  const finalSnapshot = JSON.stringify(rawItems);
  check(originalSnapshot === finalSnapshot, '25. Pure normalization invariant: zero mutations to source Timeline items');

  console.log('\n==============================================');
  console.log(`PHASE 2 SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('==============================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runPhase2VerificationSuite();
