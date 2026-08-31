/**
 * Canonical Composition Engine & Contract Test Suite (Phase 1)
 *
 * Runs deterministic tests for:
 * 1. FrameTime conversions, rounding policies, timecode formatting
 * 2. Spatial Transform normalization across 16:9, 9:16, 1:1, 4K resolutions
 * 3. Media Type Preservation & Anti-Drift checks
 * 4. Timeline → Canonical Composition Normalization
 * 5. Strict Invariant Runtime Validation & Error Reporting
 * 6. Determinism & Immutability guarantees
 * 7. Frame Evaluator playhead slicing and audio volume curves
 */

import {
  FrameTime,
  FrameRoundingPolicy,
  TransformEngine,
  CompositionValidator,
  TimelineNormalizer,
  FrameEvaluator,
  CanonicalComposition,
  CanonicalLayer,
} from '../src/lib/composition';
import { TimelineItem, StudioBlock, AspectRatioPreset } from '../src/lib/types';

function runTestSuite() {
  console.log('==================================================');
  console.log('MUEJAM CANONICAL COMPOSITION ENGINE (PHASE 1)');
  console.log('Deterministic Contract Verification Suite');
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

  // --- 1. FRAMETIME CONVERSIONS & ROUNDING POLICIES ---
  console.log('--- 1. FRAMETIME DETERMINISTIC TIMING ---');
  check(FrameTime.secondsToFrame(1.0, 30) === 30, '1.1 1.0s at 30 FPS converts to frame 30');
  check(FrameTime.secondsToFrame(2.5, 30) === 75, '1.2 2.5s at 30 FPS converts to frame 75');
  check(FrameTime.secondsToFrame(1.0, 60) === 60, '1.3 1.0s at 60 FPS converts to frame 60');
  check(FrameTime.secondsToFrame(1.0, 24) === 24, '1.4 1.0s at 24 FPS converts to frame 24');
  check(FrameTime.secondsToFrame(1.0, 25) === 25, '1.5 1.0s at 25 FPS converts to frame 25');
  check(FrameTime.secondsToFrame(0, 30) === 0, '1.6 0s converts to frame 0');
  check(FrameTime.secondsToFrame(-5, 30) === 0, '1.7 Negative seconds clamped safely to frame 0');

  // Frame to seconds
  check(FrameTime.frameToSeconds(90, 30) === 3.0, '1.8 Frame 90 at 30 FPS converts to 3.0s');
  check(FrameTime.frameToSeconds(0, 30) === 0, '1.9 Frame 0 converts to 0.0s');

  // Timecode formatting
  check(FrameTime.toTimecode(0, 30) === '00:00:00:00', '1.10 Frame 0 formats to 00:00:00:00');
  check(FrameTime.toTimecode(30, 30) === '00:00:01:00', '1.11 Frame 30 formats to 00:00:01:00');
  check(FrameTime.toTimecode(95, 30) === '00:00:03:05', '1.12 Frame 95 formats to 00:00:03:05');

  // Explicit Rounding Policy
  check(
    FrameTime.secondsToFrame(1.033, 30, FrameRoundingPolicy.ROUND_FLOOR) === 30,
    '1.13 ROUND_FLOOR converts 1.033s (30.99 frames) to 30'
  );
  check(
    FrameTime.secondsToFrame(1.001, 30, FrameRoundingPolicy.ROUND_CEIL) === 31,
    '1.14 ROUND_CEIL converts 1.001s (30.03 frames) to 31'
  );

  // --- 2. SPATIAL TRANSFORM & COORDINATE CONVERSION ---
  console.log('\n--- 2. CANONICAL SPATIAL TRANSFORMS ---');

  // 1920x1080 Landscape
  const tf1080p = TransformEngine.fromLegacy({ x: 50, y: 50, scale: 1.0, rotation: 0 }, 1920, 1080);
  check(tf1080p.x === 960 && tf1080p.y === 540, '2.1 (50%, 50%) in 1920x1080 normalizes to center (960, 540)');
  check(tf1080p.anchorX === 0.5 && tf1080p.anchorY === 0.5, '2.2 Canonical anchor point is (0.5, 0.5)');

  // 1080x1920 Vertical
  const tfVertical = TransformEngine.fromLegacy({ x: 50, y: 82, scale: 1.0, rotation: 0 }, 1080, 1920);
  check(tfVertical.x === 540 && tfVertical.y === 1574.4, '2.3 (50%, 82%) in 1080x1920 normalizes to (540, 1574.4)');

  // 1080x1080 Square
  const tfSquare = TransformEngine.fromLegacy({ x: 25, y: 75 }, 1080, 1080);
  check(tfSquare.x === 270 && tfSquare.y === 810, '2.4 (25%, 75%) in 1080x1080 normalizes to (270, 810)');

  // 3840x2160 4K
  const tf4K = TransformEngine.fromLegacy({ x: 50, y: 50 }, 3840, 2160);
  check(tf4K.x === 1920 && tf4K.y === 1080, '2.5 (50%, 50%) in 4K normalizes to (1920, 1080)');

  // Bounding Box calculation
  const bbox = TransformEngine.getBoundingBox(tf1080p);
  check(bbox.width === 960 && bbox.height === 540, '2.6 Default layer width/height is 50% of composition');
  check(bbox.left === 480 && bbox.top === 270, '2.7 Top-left bounds correctly calculated from anchor');

  // Background layer transform
  const bgTransform = TransformEngine.fromLegacy({ x: 50, y: 50 }, 1920, 1080, true);
  check(bgTransform.width === 1920 && bgTransform.height === 1080 && bgTransform.isBackground === true, '2.8 Background layer fills full composition canvas');

  // --- 3. TIMELINE NORMALIZATION & TYPE PRESERVATION ---
  console.log('\n--- 3. TIMELINE NORMALIZATION & ANTI-TYPE-DRIFT ---');

  const testTimelineItems: TimelineItem[] = [
    {
      id: 'clip_video_01',
      type: 'video',
      content: 'Main Video',
      start: 0.0,
      duration: 10.0,
      layerIndex: 0,
      url: 'https://s3.wasabi.com/test.mp4',
      volume: 0.8,
      fadeIn: 0.5,
      fadeOut: 1.0,
      transform: { x: 50, y: 50, scale: 1.0, rotation: 0 },
    },
    {
      id: 'clip_image_01',
      type: 'image',
      content: 'https://s3.wasabi.com/logo.png',
      start: 2.0,
      duration: 5.0,
      layerIndex: 1,
      url: 'https://s3.wasabi.com/logo.png',
      transform: { x: 80, y: 20, scale: 0.5, rotation: 0 },
    },
    {
      id: 'clip_text_01',
      type: 'text',
      start: 1.0,
      duration: 4.0,
      layerIndex: 2,
      content: 'Docker Masterclass',
      textStyle: {
        fontSize: 54,
        fontFamily: 'Cairo',
        color: '#FFCC00',
        textAlign: 'center',
      },
    },
    {
      id: 'clip_sub_01',
      type: 'text',
      start: 0.5,
      duration: 3.5,
      layerIndex: 3,
      content: 'كيف تحل مشكلة الـ Deployment؟',
      textStyle: {
        fontSize: 42,
        fontFamily: 'Cairo',
        color: '#FFFFFF',
      },
    },
    {
      id: 'clip_music_01',
      type: 'music',
      content: 'Background Music',
      start: 0.0,
      duration: 15.0,
      layerIndex: 0,
      audioUrl: 'https://s3.wasabi.com/bgm.mp3',
      volume: 0.3,
    },
  ];

  const testVoiceBlocks: StudioBlock[] = [
    {
      id: 'block_voice_01',
      project_id: 'proj_01',
      block_index: '0',
      created_at: new Date().toISOString(),
      content: { time: Date.now(), blocks: [], version: '2.0' },
      voice: 'Tariq',
      audioUrl: 'https://s3.wasabi.com/voice1.mp3',
      duration: 4.5,
      volume: 1.0,
    },
  ];

  const tiktokPreset: AspectRatioPreset = {
    id: 'tiktok',
    name: 'TikTok',
    width: 720,
    height: 1280,
    ratio: 9 / 16,
    description: 'Vertical',
  };

  const comp = TimelineNormalizer.normalize({
    projectId: 'proj_test_001',
    projectName: 'DevOps Masterclass',
    timelineItems: testTimelineItems,
    voiceBlocks: testVoiceBlocks,
    preset: tiktokPreset,
    fps: 30,
  });

  check(comp.width === 720 && comp.height === 1280, '3.1 Composition dimensions resolved to 720x1280');
  check(comp.fps === 30, '3.2 Composition FPS is 30');
  check(comp.durationFrames === 450, '3.3 Total duration is 450 frames (15.0s music track)');
  check(comp.layers.length === 4, '3.4 Normalized 4 visual layers');
  check(comp.audioLayers.length === 2, '3.5 Normalized 2 audio layers (1 music + 1 voice)');

  // Semantic Type Preservation Checks
  const videoLayer = comp.layers.find((l) => l.id === 'clip_video_01');
  check(videoLayer !== undefined && videoLayer.type === 'video', '3.6 Video item preserved strictly as "video" (No type drift)');

  const imageLayer = comp.layers.find((l) => l.id === 'clip_image_01');
  check(imageLayer !== undefined && imageLayer.type === 'image', '3.7 Image item preserved strictly as "image"');

  const textLayer = comp.layers.find((l) => l.id === 'clip_text_01');
  check(textLayer !== undefined && textLayer.type === 'text', '3.8 Text item preserved strictly as "text"');
  check(textLayer?.textData?.content === 'Docker Masterclass', '3.9 Text content preserved in CanonicalTextData');

  const subLayer = comp.layers.find((l) => l.id === 'clip_sub_01');
  check(subLayer !== undefined && subLayer.type === 'text', '3.10 Subtitle text item preserved strictly as "text"');

  // Frame Timing Checks
  check(videoLayer?.startFrame === 0 && videoLayer?.endFrame === 300, '3.11 Video clip frames [0, 300] (0.0s - 10.0s)');
  check(imageLayer?.startFrame === 60 && imageLayer?.endFrame === 210, '3.12 Image clip frames [60, 210] (2.0s - 7.0s)');
  check(textLayer?.startFrame === 30 && textLayer?.endFrame === 150, '3.13 Text clip frames [30, 150] (1.0s - 5.0s)');

  // Audio Data & Fades in Frames
  check(videoLayer?.audioData?.volume === 0.8, '3.14 Video volume preserved');
  check(videoLayer?.audioData?.fadeInFrames === 15, '3.15 0.5s fade in converts to 15 frames at 30 FPS');
  check(videoLayer?.audioData?.fadeOutFrames === 30, '3.16 1.0s fade out converts to 30 frames at 30 FPS');

  // --- 4. DETERMINISM & IMMUTABILITY ---
  console.log('\n--- 4. DETERMINISM & IMMUTABILITY ---');

  const comp2 = TimelineNormalizer.normalize({
    projectId: 'proj_test_001',
    projectName: 'DevOps Masterclass',
    timelineItems: testTimelineItems,
    voiceBlocks: testVoiceBlocks,
    preset: tiktokPreset,
    fps: 30,
  });

  check(
    JSON.stringify(comp) === JSON.stringify(comp2),
    '4.1 Normalizing same input twice produces byte-for-byte deterministic snapshots'
  );
  check(Object.isFrozen(comp) && Object.isFrozen(comp.layers), '4.2 Composition and layers array are frozen (immutable)');

  // --- 5. STRICT RUNTIME VALIDATION & ERROR REPORTING ---
  console.log('\n--- 5. RUNTIME VALIDATION & ERROR REPORTING ---');

  const validReport = CompositionValidator.validate(comp);
  check(validReport.isValid === true && validReport.errors.length === 0, '5.1 Valid composition passes validation with 0 errors');

  // Test invalid composition structures
  const invalidComp: CanonicalComposition = {
    ...comp,
    width: -100, // Invalid negative width
    height: 0, // Invalid zero height
    fps: 0, // Invalid 0 fps
    durationFrames: -5, // Invalid negative duration
  };

  const invalidReport = CompositionValidator.validate(invalidComp);
  check(invalidReport.isValid === false, '5.2 Rejected invalid dimensions and FPS');
  check(invalidReport.errors.some((e) => e.code === 'INVALID_WIDTH'), '5.3 Caught INVALID_WIDTH error');
  check(invalidReport.errors.some((e) => e.code === 'INVALID_HEIGHT'), '5.4 Caught INVALID_HEIGHT error');
  check(invalidReport.errors.some((e) => e.code === 'INVALID_FPS'), '5.5 Caught INVALID_FPS error');
  check(invalidReport.errors.some((e) => e.code === 'INVALID_DURATION'), '5.6 Caught INVALID_DURATION error');

  // Test inverted layer frame range
  const brokenLayer: CanonicalLayer = {
    ...videoLayer!,
    startFrame: 100,
    endFrame: 50, // end < start
    durationFrames: 50,
  };
  const layerErrors: any[] = [];
  CompositionValidator.validateLayer(brokenLayer, 'testLayer', layerErrors, []);
  check(layerErrors.some((e) => e.code === 'INVERTED_FRAME_RANGE'), '5.7 Caught INVERTED_FRAME_RANGE error when end < start');

  // --- 6. FRAME EVALUATOR SLICING & TIME INTERPOLATION ---
  console.log('\n--- 6. FRAME EVALUATOR AT EXACT PLAYHEADS ---');

  // Evaluate at frame 0 (Time: 0.0s)
  const frame0 = FrameEvaluator.evaluate(comp, 0);
  check(frame0.frameNumber === 0 && frame0.timeSeconds === 0.0, '6.1 Evaluated at frame 0 (0.0s)');
  check(frame0.activeVisualLayers.length === 1 && frame0.activeVisualLayers[0].layer.id === 'clip_video_01', '6.2 Only main video is active at frame 0');

  // Evaluate at frame 45 (Time: 1.5s)
  const frame45 = FrameEvaluator.evaluate(comp, 45);
  check(frame45.timeSeconds === 1.5, '6.3 Evaluated at frame 45 (1.5s)');
  // At 1.5s: video (0-10s), text (1-5s), subtitle (0.5-4s) are active
  check(frame45.activeVisualLayers.length === 3, '6.4 Three visual layers active at 1.5s (video, text, subtitle)');

  // Verify zIndex sorting for proper render stacking (video bottom -> text top)
  const zIndices = frame45.activeVisualLayers.map((l) => l.layer.zIndex);
  const isSortedAsc = zIndices.every((val, i, arr) => i === 0 || arr[i - 1] <= val);
  check(isSortedAsc, '6.5 Active visual layers are strictly sorted by zIndex ascending for compositing');

  // Evaluate Audio Volume with Fade In
  // Video clip has 15-frame fadeIn. At frame 7 (halfway), volume should be ~ half of 0.8 = 0.4
  const frame7 = FrameEvaluator.evaluate(comp, 7);
  const videoAudio = frame7.activeAudioLayers.find((a) => a.layer.id === 'clip_video_01');
  check(
    videoAudio !== undefined && Math.abs(videoAudio.effectiveVolume - 0.373) < 0.02,
    '6.6 Video fade in curve evaluated smoothly at frame 7'
  );

  console.log('\n==============================================');
  console.log(`CANONICAL COMPOSITION TEST SUMMARY: ${passed}/${passed + failed} CHECKS PASSED, ${failed} FAILED`);
  console.log('==============================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTestSuite();
