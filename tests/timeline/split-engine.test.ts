import assert from 'node:assert';
import { TimelineItem, StudioBlock } from '../../src/lib/types';
import { TimelineSplitEngine } from '../../src/lib/timeline/split-engine';

console.log('================================================================');
console.log('Muejam Studio — Canonical Split Engine Acceptance Test Suite');
console.log('================================================================\n');

let passedTests = 0;
let failedTests = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ [PASS] ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}`);
    console.error(`     Reason: ${err.message}`);
    failedTests++;
  }
}

// -------------------------------------------------------------
// 1. FRAME ACCURACY & TIME QUANTIZATION
// -------------------------------------------------------------
console.log('1. Frame Accuracy & Time Quantization');

test('Quantizes split time to exact frame boundaries at 30 fps', () => {
  const quantized = TimelineSplitEngine.quantizeToFrame(1.033, 30);
  assert.strictEqual(quantized, 1.0333333333333334);
});

test('Quantizes split time to exact frame boundaries at 24 fps', () => {
  const quantized = TimelineSplitEngine.quantizeToFrame(1.51, 24);
  assert.strictEqual(quantized, 1.5); // Frame 36 / 24 = 1.5
});

test('Quantizes split time to exact frame boundaries at 60 fps', () => {
  const quantized = TimelineSplitEngine.quantizeToFrame(2.008, 60);
  assert.strictEqual(quantized, 2.0); // Frame 120 / 60 = 2.0
});

test('Supports fractional frame rates (29.97 fps)', () => {
  const fps = 29.97;
  const quantized = TimelineSplitEngine.quantizeToFrame(3.0, fps);
  assert(Math.abs(quantized - 3.0) < 0.02, 'Quantized value close to 3.0s at 29.97fps');
});

// -------------------------------------------------------------
// 2. CONTINUITY INVARIANTS & SOURCE OFFSETS
// -------------------------------------------------------------
console.log('\n2. Continuity Invariants & Source Offsets');

test('Split video clip in the middle preserves total span and source continuity', () => {
  const item: TimelineItem = {
    id: 'clip-alpha',
    type: 'video',
    start: 2.0,
    duration: 6.0,
    content: 'scene1.mp4',
    url: 'https://cdn.example.com/scene1.mp4',
    mediaStartOffset: 1.5,
    layerId: 'layer-visual-1',
    layerIndex: 0,
    playbackRate: 1.0,
  };

  const res = TimelineSplitEngine.splitTimelineItem(item, 5.0, { fps: 30 });
  assert.strictEqual(res.success, true);
  assert(res.left && res.right);

  // Left clip invariants
  assert.strictEqual(res.left.id, 'clip-alpha', 'Left clip preserves original ID');
  assert.strictEqual(res.left.start, 2.0, 'Left clip starts at original start');
  assert.strictEqual(res.left.duration, 3.0, 'Left clip ends at split time (5.0 - 2.0 = 3.0)');
  assert.strictEqual(res.left.mediaStartOffset, 1.5, 'Left clip preserves initial offset');
  assert.strictEqual(res.left.layerId, 'layer-visual-1', 'Left clip preserves layerId');
  assert.strictEqual(res.left.type, 'video', 'Left clip type remains video');

  // Right clip invariants
  assert.notStrictEqual(res.right.id, 'clip-alpha', 'Right clip gets new unique ID');
  assert.strictEqual(res.right.start, 5.0, 'Right clip starts exactly at split time');
  assert.strictEqual(res.right.duration, 3.0, 'Right clip duration is 3.0 (8.0 - 5.0 = 3.0)');
  assert.strictEqual(res.right.mediaStartOffset, 4.5, 'Right clip offset = 1.5 + 3.0 = 4.5');
  assert.strictEqual(res.right.layerId, 'layer-visual-1', 'Right clip preserves layerId');
  assert.strictEqual(res.right.type, 'video', 'Right clip type remains video');

  // Boundary continuity
  assert.strictEqual(
    Number((res.left.duration + res.right.duration).toFixed(4)),
    item.duration,
    'Sum of durations matches original'
  );
  assert.strictEqual(res.left.start + res.left.duration, res.right.start, 'Clips meet exactly');
});

test('Correctly computes mediaStartOffset with non-1.0 playbackRate (2x speed)', () => {
  const item: TimelineItem = {
    id: 'clip-speed',
    type: 'video',
    start: 0,
    duration: 4.0,
    content: 'speed.mp4',
    mediaStartOffset: 0.5,
    playbackRate: 2.0, // 2x playback speed
  };

  const res = TimelineSplitEngine.splitTimelineItem(item, 2.0, { fps: 30 });
  assert.strictEqual(res.success, true);
  assert(res.left && res.right);

  // At 2x speed, 2.0s timeline time consumes 4.0s of source media
  assert.strictEqual(res.left.duration, 2.0);
  assert.strictEqual(res.right.mediaStartOffset, 0.5 + (2.0 * 2.0), 'Right offset = 0.5 + 4.0 = 4.5');
});

// -------------------------------------------------------------
// 3. BOUNDARY SAFETY & INVALID CUTS
// -------------------------------------------------------------
console.log('\n3. Boundary Safety & Invalid Cuts');

test('Rejects split before clip start', () => {
  const item: TimelineItem = { id: 'c1', type: 'video', start: 5.0, duration: 4.0, content: 'a.mp4' };
  const res = TimelineSplitEngine.splitTimelineItem(item, 3.0);
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.reason, 'NOT_WITHIN_CLIP');
});

test('Rejects split after clip end', () => {
  const item: TimelineItem = { id: 'c1', type: 'video', start: 5.0, duration: 4.0, content: 'a.mp4' };
  const res = TimelineSplitEngine.splitTimelineItem(item, 10.0);
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.reason, 'NOT_WITHIN_CLIP');
});

test('Rejects split too close to start edge (< 0.1s)', () => {
  const item: TimelineItem = { id: 'c1', type: 'video', start: 5.0, duration: 4.0, content: 'a.mp4' };
  const res = TimelineSplitEngine.splitTimelineItem(item, 5.05); // only 0.05s from start
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.reason, 'TOO_CLOSE_TO_EDGE');
});

test('Rejects split too close to end edge (< 0.1s)', () => {
  const item: TimelineItem = { id: 'c1', type: 'video', start: 5.0, duration: 4.0, content: 'a.mp4' };
  const res = TimelineSplitEngine.splitTimelineItem(item, 8.96); // only 0.04s from end
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.reason, 'TOO_CLOSE_TO_EDGE');
});

// -------------------------------------------------------------
// 4. TRANSITIONS & ANIMATIONS HYGIENE
// -------------------------------------------------------------
console.log('\n4. Transitions & Animations Hygiene');

test('Preserves outer boundary transitions and clears internal split boundary', () => {
  const item: TimelineItem = {
    id: 'c-trans',
    type: 'video',
    start: 1.0,
    duration: 6.0,
    content: 'scene.mp4',
    transitionIn: { type: 'crossfade', duration: 0.5 },
    transitionOut: { type: 'wipe_left', duration: 0.5 },
    transition: { preset: 'fade' }, // legacy transition
    animation: {
      in: { type: 'fade', duration: 0.3 },
      out: { type: 'slide', duration: 0.3 },
    },
    fadeIn: 0.2,
    fadeOut: 0.4,
  };

  const res = TimelineSplitEngine.splitTimelineItem(item, 4.0, { fps: 30 });
  assert.strictEqual(res.success, true);
  assert(res.left && res.right);

  // Left clip retains entrance transition & animation, clears exit
  assert.deepStrictEqual(res.left.transitionIn, { type: 'crossfade', duration: 0.5 });
  assert.strictEqual(res.left.transitionOut, undefined, 'Left clip out-transition must be cleared');
  assert.strictEqual(res.left.transition, undefined, 'Left clip legacy transition cleared at boundary');
  assert.deepStrictEqual(res.left.animation?.in, { type: 'fade', duration: 0.3 });
  assert.strictEqual(res.left.animation?.out, undefined, 'Left animation out cleared');
  assert.strictEqual(res.left.fadeIn, 0.2);
  assert.strictEqual(res.left.fadeOut, undefined);

  // Right clip clears entrance transition & animation, retains exit
  assert.strictEqual(res.right.transitionIn, undefined, 'Right clip in-transition must be cleared');
  assert.deepStrictEqual(res.right.transitionOut, { type: 'wipe_left', duration: 0.5 });
  assert.deepStrictEqual(res.right.animation?.out, { type: 'slide', duration: 0.3 });
  assert.strictEqual(res.right.animation?.in, undefined, 'Right animation in cleared');
  assert.strictEqual(res.right.fadeIn, undefined);
  assert.strictEqual(res.right.fadeOut, 0.4);
});

// -------------------------------------------------------------
// 5. SUBTITLES & WORDS SPLITTING
// -------------------------------------------------------------
console.log('\n5. Subtitles & Words Splitting');

test('Splits word timestamps and assigns relative offsets to right clip', () => {
  const item: TimelineItem = {
    id: 'subtitle-clip',
    type: 'text',
    start: 0,
    duration: 4.0,
    content: 'Hello world of video editing',
    words: [
      { word: 'Hello', start: 0.2, end: 0.8 },
      { word: 'world', start: 0.9, end: 1.5 },
      { word: 'of', start: 2.1, end: 2.4 },
      { word: 'video', start: 2.5, end: 3.2 },
      { word: 'editing', start: 3.3, end: 3.9 },
    ],
  };

  const res = TimelineSplitEngine.splitTimelineItem(item, 2.0, { fps: 30 });
  assert.strictEqual(res.success, true);
  assert(res.left && res.right);

  assert.strictEqual(res.left.words?.length, 2);
  assert.strictEqual(res.left.words?.[0].word, 'Hello');
  assert.strictEqual(res.left.words?.[1].word, 'world');

  assert.strictEqual(res.right.words?.length, 3);
  assert.strictEqual(res.right.words?.[0].word, 'of');
  // At split = 2.0, 'of' was at 2.1 - 2.4, so in right clip it becomes 0.1 - 0.4
  assert.strictEqual(res.right.words?.[0].start, 0.1);
  assert.strictEqual(res.right.words?.[0].end, 0.4);
  assert.strictEqual(res.right.words?.[1].word, 'video');
  assert.strictEqual(res.right.words?.[1].start, 0.5);
});

// -------------------------------------------------------------
// 6. VOICE BLOCK (STUDIOBLOCK) SPLITTING
// -------------------------------------------------------------
console.log('\n6. Voice Block (StudioBlock) Splitting');

test('Splits StudioBlock preserving duration and trimStart', () => {
  const block: StudioBlock = {
    id: 'block-voice-1',
    project_id: 'proj-1',
    block_index: '0',
    content: { blocks: [{ type: 'paragraph', data: { text: 'Voice narration text' } }] },
    created_at: new Date().toISOString(),
    duration: 6.0,
    trimStart: 1.0,
    audioUrl: 'https://cdn.example.com/voice.mp3',
    playbackRate: 1.0,
  };

  const res = TimelineSplitEngine.splitStudioBlock(block, 2.0, 5.0, { fps: 30 });
  assert.strictEqual(res.success, true);
  assert(res.left && res.right);

  assert.strictEqual(res.left.duration, 3.0, 'Left block duration = 5.0 - 2.0 = 3.0');
  assert.strictEqual(res.right.duration, 3.0, 'Right block duration = 8.0 - 5.0 = 3.0');
  assert.strictEqual(res.right.trimStart, 4.0, 'Right trimStart = 1.0 + 3.0 = 4.0');
  assert.notStrictEqual(res.right.id, block.id, 'Right block has unique UUID');
});

// -------------------------------------------------------------
// SUMMARY
// -------------------------------------------------------------
console.log('\n================================================================');
console.log(`Results: ${passedTests} Passed, ${failedTests} Failed`);
console.log('================================================================');

if (failedTests > 0) {
  process.exit(1);
}
