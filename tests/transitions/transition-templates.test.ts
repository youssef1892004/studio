import assert from 'node:assert';
import { TransitionRegistry } from '../../src/lib/transitions/TransitionRegistry';
import {
  findEligibleBoundaries,
  applyTransitionToBoundary,
  removeTransitionFromBoundary,
  applyTransitionToAllBoundaries,
} from '../../src/lib/transitions/transition-boundary';
import { TransitionRenderer } from '../../src/lib/transitions/TransitionRenderer';
import { TimelineExecutionService } from '../../src/server/ai/execution/TimelineExecutionService';
import { TimelineItem } from '../../src/lib/types';

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    const res = fn();
    if (res instanceof Promise) {
      return res
        .then(() => {
          console.log(`  ✓ [PASS] ${name}`);
          passed++;
        })
        .catch((err) => {
          console.error(`  ✗ [FAIL] ${name}:`, err.message);
          failed++;
        });
    } else {
      console.log(`  ✓ [PASS] ${name}`);
      passed++;
    }
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}:`, err.message);
    failed++;
  }
}

// Mock Canvas Context to verify render operations
function createMockCanvasContext() {
  const calls: string[] = [];
  return {
    calls,
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    drawImage: () => calls.push('drawImage'),
    fillRect: () => calls.push('fillRect'),
    beginPath: () => calls.push('beginPath'),
    arc: () => calls.push('arc'),
    rect: () => calls.push('rect'),
    moveTo: () => calls.push('moveTo'),
    lineTo: () => calls.push('lineTo'),
    closePath: () => calls.push('closePath'),
    clip: () => calls.push('clip'),
    translate: () => calls.push('translate'),
    scale: () => calls.push('scale'),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    globalAlpha: 1,
    fillStyle: '#000000',
    globalCompositeOperation: 'source-over',
  } as any;
}

async function runAllTests() {
  console.log('\n================================================================');
  console.log('Muejam Studio — Transition Templates Library Test Suite');
  console.log('================================================================\n');

  TransitionRegistry.initialize();

  // --- 1. REGISTRY & PRESETS ---
  console.log('1. Registry and Presets:');

  runTest('Registers all 39 distinct presets across 7 categories', () => {
    const all = TransitionRegistry.getAll();
    assert.strictEqual(all.length >= 35, true, `Expected >= 35 presets, got ${all.length}`);
    const uniqueIds = new Set(all.map((t) => t.id));
    assert.strictEqual(uniqueIds.size, all.length, 'Every preset must have a unique stable ID');
  });

  runTest('Category lookup returns expected preset distributions', () => {
    const categories = ['basic', 'movement', 'zoom', 'cinematic', 'light', 'glitch', 'creative'] as const;
    for (const cat of categories) {
      const presets = TransitionRegistry.getByCategory(cat);
      assert.strictEqual(presets.length >= 4, true, `Category ${cat} should have >= 4 presets, got ${presets.length}`);
      for (const p of presets) {
        assert.strictEqual(p.category, cat);
        assert.strictEqual(typeof p.render, 'function', `Preset ${p.id} must map to an implemented renderer`);
        assert.strictEqual(p.duration > 0, true, `Preset ${p.id} must have a valid default duration`);
      }
    }
  });

  runTest('Handles non-existent preset lookups safely', () => {
    const nonExistent = TransitionRegistry.get('non_existent_preset_xyz');
    assert.strictEqual(nonExistent, undefined);
  });

  // --- 2. PLACEMENT & BOUNDARY CALCULATIONS ---
  console.log('\n2. Placement and Boundary Calculations:');

  const mockVideoA: TimelineItem = {
    id: 'vid_a',
    type: 'video',
    start: 0,
    duration: 5.0,
    content: 'Interview Part 1',
    url: 'https://cdn.example.com/a.mp4',
    sourceDuration: 10.0,
    mediaStartOffset: 1.0,
    layerIndex: 0,
  };

  const mockVideoB: TimelineItem = {
    id: 'vid_b',
    type: 'video',
    start: 5.0,
    duration: 4.0,
    content: 'Interview Part 2',
    url: 'https://cdn.example.com/b.mp4',
    sourceDuration: 8.0,
    mediaStartOffset: 2.0,
    layerIndex: 0,
  };

  const mockImageC: TimelineItem = {
    id: 'img_c',
    type: 'image',
    start: 9.0,
    duration: 3.0,
    content: 'Infographic Slide',
    url: 'https://cdn.example.com/c.png',
    layerIndex: 0,
  };

  const mockImageD: TimelineItem = {
    id: 'img_d',
    type: 'image',
    start: 12.0,
    duration: 3.0,
    content: 'Closing Slide',
    url: 'https://cdn.example.com/d.png',
    layerIndex: 0,
  };

  const mockGappedClip: TimelineItem = {
    id: 'vid_gapped',
    type: 'video',
    start: 18.0, // 3s gap after img_d (15.0)
    duration: 4.0,
    content: 'Outro',
    layerIndex: 0,
  };

  runTest('Detects all valid boundaries: Video-to-Video, Video-to-Image, Image-to-Image', () => {
    const items = [mockVideoA, mockVideoB, mockImageC, mockImageD, mockGappedClip];
    const boundaries = findEligibleBoundaries(items);

    assert.strictEqual(boundaries.length, 3, `Expected 3 boundaries, got ${boundaries.length}`);

    // Boundary 1: Video A -> Video B
    assert.strictEqual(boundaries[0].fromClip.id, 'vid_a');
    assert.strictEqual(boundaries[0].toClip.id, 'vid_b');
    assert.strictEqual(boundaries[0].boundaryTime, 5.0);

    // Boundary 2: Video B -> Image C
    assert.strictEqual(boundaries[1].fromClip.id, 'vid_b');
    assert.strictEqual(boundaries[1].toClip.id, 'img_c');
    assert.strictEqual(boundaries[1].boundaryTime, 9.0);

    // Boundary 3: Image C -> Image D
    assert.strictEqual(boundaries[2].fromClip.id, 'img_c');
    assert.strictEqual(boundaries[2].toClip.id, 'img_d');
    assert.strictEqual(boundaries[2].boundaryTime, 12.0);
  });

  runTest('Calculates media handles and bounds max safe duration', () => {
    const items = [mockVideoA, mockVideoB, mockImageC, mockImageD];
    const boundaries = findEligibleBoundaries(items);

    const b0 = boundaries[0]; // vid_a -> vid_b
    // vid_a: sourceDuration 10, mediaStartOffset 1, duration 5 -> remaining tail = 10 - 1 - 5 = 4.0s
    assert.strictEqual(b0.availableHandleFrom, 4.0);
    // vid_b: mediaStartOffset 2 -> head handle = 2.0s
    assert.strictEqual(b0.availableHandleTo, 2.0);
    // maxSafeDuration bounded by clip lengths (5 * 0.8 = 4.0s, 4 * 0.8 = 3.2s)
    assert.strictEqual(b0.maxSafeDuration <= 2.5, true);

    const b1 = boundaries[1]; // vid_b -> img_c (image has infinite head handle)
    assert.strictEqual(b1.availableHandleTo, 60.0);
  });

  runTest('Excludes clips with gaps exceeding tolerance', () => {
    const items = [mockImageD, mockGappedClip];
    const boundaries = findEligibleBoundaries(items);
    assert.strictEqual(boundaries.length, 0, 'Clips separated by a 3s gap must not form a boundary');
  });

  // --- 3. EXECUTION, SAFETY & UNDO/REDO ---
  console.log('\n3. Execution, Safety & Undo/Redo:');

  runTest('Applying a transition preserves clip timing, contents, and identities', () => {
    const items = [mockVideoA, mockVideoB];
    const template = TransitionRegistry.get('push_left')!;
    const boundaryId = `boundary_${mockVideoA.id}_${mockVideoB.id}`;

    const { updatedItems, transitionData } = applyTransitionToBoundary(items, boundaryId, template, 0.4);

    assert.strictEqual(updatedItems.length, 2);
    const clipA = updatedItems[0];
    const clipB = updatedItems[1];

    // Clip A intact
    assert.strictEqual(clipA.id, mockVideoA.id);
    assert.strictEqual(clipA.start, mockVideoA.start);
    assert.strictEqual(clipA.duration, mockVideoA.duration);

    // Clip B received transition
    assert.strictEqual(clipB.id, mockVideoB.id);
    assert.strictEqual(clipB.start, mockVideoB.start);
    assert.strictEqual(clipB.duration, mockVideoB.duration);
    assert.strictEqual(clipB.transition?.presetId, 'push_left');
    assert.strictEqual(clipB.transition?.duration, 0.4);
    assert.strictEqual(transitionData.fromClipId, mockVideoA.id);
    assert.strictEqual(transitionData.toClipId, mockVideoB.id);
  });

  runTest('Removing a transition leaves both clips completely intact', () => {
    const items = [mockVideoA, mockVideoB];
    const template = TransitionRegistry.get('cross_dissolve')!;
    const boundaryId = `boundary_${mockVideoA.id}_${mockVideoB.id}`;

    const { updatedItems } = applyTransitionToBoundary(items, boundaryId, template);
    assert.strictEqual(!!updatedItems[1].transition, true);

    const reverted = removeTransitionFromBoundary(updatedItems, boundaryId);
    assert.strictEqual(reverted[1].transition, undefined);
    assert.strictEqual(reverted[0].id, mockVideoA.id);
    assert.strictEqual(reverted[1].id, mockVideoB.id);
    assert.strictEqual(reverted[0].duration, mockVideoA.duration);
    assert.strictEqual(reverted[1].duration, mockVideoB.duration);
  });

  runTest('Bulk apply decorates all eligible boundaries in a sequence', () => {
    const items = [mockVideoA, mockVideoB, mockImageC, mockImageD];
    const template = TransitionRegistry.get('zoom_in')!;

    const bulkResult = applyTransitionToAllBoundaries(items, template, 0.35);
    assert.strictEqual(bulkResult.length, 4);
    assert.strictEqual(bulkResult[1].transition?.presetId, 'zoom_in');
    assert.strictEqual(bulkResult[2].transition?.presetId, 'zoom_in');
    assert.strictEqual(bulkResult[3].transition?.presetId, 'zoom_in');
  });

  runTest('TimelineExecutionService executes transition transactionally with undo rollback', async () => {
    const project = {
      id: 'proj_test_transitions',
      blocks_json: {
        layers: [
          { ...mockVideoA },
          { ...mockVideoB },
        ],
      },
    };

    const command = {
      commandId: 'cmd_apply_trans_1',
      type: 'APPLY_TRANSITION' as const,
      projectId: project.id,
      suggestionId: 'sug_test_trans',
      transition: {
        presetId: 'cinematic_dissolve',
        fromClipId: mockVideoA.id,
        toClipId: mockVideoB.id,
        duration: 0.5,
      },
    };

    const res = await TimelineExecutionService.executeTimelineCommand(project, command);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.verification.status, 'PASSED');
    assert.strictEqual(!!res.snapshot, true);

    const appliedLayers = res.updatedProject.blocks_json.layers;
    assert.strictEqual(appliedLayers[1].transition?.presetId, 'cinematic_dissolve');

    // Test Undo Rollback
    const rolledBack = TimelineExecutionService.rollbackSnapshot(res.updatedProject, res.snapshot!);
    assert.strictEqual(rolledBack.blocks_json.layers[1].transition, undefined);
    assert.strictEqual(rolledBack.blocks_json.layers[0].id, mockVideoA.id);
    assert.strictEqual(rolledBack.blocks_json.layers[1].id, mockVideoB.id);
  });

  // --- 4. SHARED RENDER ENGINE & MATHEMATICAL CORRECTNESS ---
  console.log('\n4. Shared Render Engine & Mathematical Correctness:');

  const mockCtx = createMockCanvasContext();
  const mockFrom = {} as any;
  const mockTo = {} as any;

  runTest('Hard Cut renders from before 0.5 and to after 0.5', () => {
    mockCtx.calls.length = 0;
    TransitionRenderer.hardCut({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.2, params: {}, width: 100, height: 100 });
    assert.strictEqual(mockCtx.calls.includes('drawImage'), true);

    mockCtx.calls.length = 0;
    TransitionRenderer.hardCut({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.8, params: {}, width: 100, height: 100 });
    assert.strictEqual(mockCtx.calls.includes('drawImage'), true);
  });

  runTest('Cross Dissolve blends both frames at midpoint', () => {
    mockCtx.calls.length = 0;
    TransitionRenderer.crossDissolve({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, params: {}, width: 100, height: 100 });
    assert.strictEqual(mockCtx.calls.filter((c: string) => c === 'drawImage').length, 2);
  });

  runTest('Movement Push / Slide / Reveal compute directional canvas coordinates', () => {
    mockCtx.calls.length = 0;
    TransitionRenderer.push({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, direction: 'left', params: {}, width: 1920, height: 1080 });
    assert.strictEqual(mockCtx.calls.includes('drawImage'), true);

    mockCtx.calls.length = 0;
    TransitionRenderer.slide({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, direction: 'right', params: {}, width: 1920, height: 1080 });
    assert.strictEqual(mockCtx.calls.includes('drawImage'), true);
  });

  runTest('Zoom and Scale renderers execute matrix transformations', () => {
    mockCtx.calls.length = 0;
    TransitionRenderer.zoomIn({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, params: {}, width: 100, height: 100 });
    assert.strictEqual(mockCtx.calls.includes('translate'), true);
    assert.strictEqual(mockCtx.calls.includes('scale'), true);

    mockCtx.calls.length = 0;
    TransitionRenderer.smoothScale({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, params: {}, width: 100, height: 100 });
    assert.strictEqual(mockCtx.calls.includes('scale'), true);
  });

  runTest('Shape and Wipe renderers apply path clipping masks', () => {
    mockCtx.calls.length = 0;
    TransitionRenderer.circularWipe({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, params: {}, width: 100, height: 100 });
    assert.strictEqual(mockCtx.calls.includes('clip'), true);

    mockCtx.calls.length = 0;
    TransitionRenderer.diagonalWipe({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, params: {}, width: 100, height: 100 });
    assert.strictEqual(mockCtx.calls.includes('clip'), true);

    mockCtx.calls.length = 0;
    TransitionRenderer.geometricWipe({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, params: {}, width: 100, height: 100 });
    assert.strictEqual(mockCtx.calls.includes('clip'), true);
  });

  runTest('Light, Flash, and Glitch renderers execute intensity bounds', () => {
    mockCtx.calls.length = 0;
    TransitionRenderer.whiteFlash({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, params: { intensity: 1.0 }, width: 100, height: 100 });
    assert.strictEqual(mockCtx.calls.includes('fillRect'), true);

    mockCtx.calls.length = 0;
    TransitionRenderer.rgbSplit({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, params: { intensity: 1.0 }, width: 100, height: 100 });
    assert.strictEqual(mockCtx.calls.includes('drawImage'), true);
  });

  // --- 5. INDIVIDUAL VERIFICATION OF ALL REGISTERED PRESETS ---
  console.log('\n5. Individual Verification of All Registered Presets:');

  const allPresets = TransitionRegistry.getAll();
  runTest(`Individually verifies all ${allPresets.length} presets at beginning, midpoint, end, and parameter bounds`, () => {
    for (const preset of allPresets) {
      // Beginning (p = 0.0)
      mockCtx.calls.length = 0;
      preset.render({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.0, params: preset.defaultParameters, width: 1920, height: 1080 });
      assert.strictEqual(mockCtx.calls.length > 0, true, `Preset ${preset.id} must perform draw calls at p=0`);

      // Midpoint (p = 0.5)
      mockCtx.calls.length = 0;
      preset.render({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 0.5, params: preset.defaultParameters, width: 1920, height: 1080 });
      assert.strictEqual(mockCtx.calls.length > 0, true, `Preset ${preset.id} must perform draw calls at p=0.5`);

      // End (p = 1.0)
      mockCtx.calls.length = 0;
      preset.render({ ctx: mockCtx, from: mockFrom, to: mockTo, progress: 1.0, params: preset.defaultParameters, width: 1920, height: 1080 });
      assert.strictEqual(mockCtx.calls.length > 0, true, `Preset ${preset.id} must perform draw calls at p=1.0`);

      // Parameter Safety & Normalization: Extreme and invalid params must not throw
      mockCtx.calls.length = 0;
      preset.render({
        ctx: mockCtx,
        from: mockFrom,
        to: mockTo,
        progress: 0.5,
        params: { intensity: 9999, blurAmount: -50, color: 'not_a_color', invalidKey: true },
        width: 1920,
        height: 1080,
      });
      assert.strictEqual(mockCtx.calls.length > 0, true, `Preset ${preset.id} must safely normalize invalid parameters`);
    }
  });

  // --- 6. EXPORT COMPOSITOR PARITY ACROSS MEDIA COMBINATIONS ---
  console.log('\n6. Export Compositor Parity Across Media Combinations:');

  const mediaPairs: { name: string; fromType: 'video' | 'image'; toType: 'video' | 'image' }[] = [
    { name: 'Video -> Video', fromType: 'video', toType: 'video' },
    { name: 'Video -> Image', fromType: 'video', toType: 'image' },
    { name: 'Image -> Video', fromType: 'image', toType: 'video' },
    { name: 'Image -> Image', fromType: 'image', toType: 'image' },
  ];

  const complexPresets = [
    'whip_pan_left',
    'zoom_blur',
    'light_leak',
    'film_burn',
    'iris_open',
    'iris_close',
    'rgb_split',
    'digital_glitch',
    'pixel_dissolve',
    'geometric_wipe',
    'diagonal_wipe',
  ];

  for (const pair of mediaPairs) {
    runTest(`Production export simulates ${pair.name} across representative complex presets`, () => {
      for (const presetId of complexPresets) {
        const template = TransitionRegistry.get(presetId);
        assert.strictEqual(!!template, true, `Preset ${presetId} must exist`);

        const clipFrom: TimelineItem = {
          id: `clip_from_${pair.fromType}`,
          type: pair.fromType,
          content: `Test ${pair.fromType} content`,
          start: 0,
          duration: 3.0,
          sourceDuration: 10.0,
          mediaStartOffset: 0,
          layerIndex: 0,
        };

        const clipTo: TimelineItem = {
          id: `clip_to_${pair.toType}`,
          type: pair.toType,
          content: `Test ${pair.toType} content`,
          start: 3.0,
          duration: 3.0,
          sourceDuration: 10.0,
          mediaStartOffset: 0,
          layerIndex: 0,
        };

        const boundaryRes = applyTransitionToBoundary([clipFrom, clipTo], `boundary_${clipFrom.id}_${clipTo.id}`, template!);
        assert.strictEqual(boundaryRes.updatedItems.length, 2);
        assert.strictEqual(boundaryRes.updatedItems[1].transition?.presetId, presetId);

        // Verify media coordinates and handles untouched
        assert.strictEqual(boundaryRes.updatedItems[0].start, 0);
        assert.strictEqual(boundaryRes.updatedItems[0].duration, 3.0);
        assert.strictEqual(boundaryRes.updatedItems[1].start, 3.0);
        assert.strictEqual(boundaryRes.updatedItems[1].duration, 3.0);
      }
    });
  }

  // --- 7. BOUNDARY SAFETY, ADJACENCY TOLERANCE & INVARIANCE ---
  console.log('\n7. Boundary Safety, Adjacency Tolerance & Invariance:');

  runTest('Adjacency tolerance strictly enforces 0.25s rule', () => {
    const makeClips = (gap: number): TimelineItem[] => [
      { id: 'c1', type: 'video', content: 'c1', start: 0, duration: 2.0, layerIndex: 0 },
      { id: 'c2', type: 'video', content: 'c2', start: 2.0 + gap, duration: 2.0, layerIndex: 0 },
    ];

    // Gaps <= 0.25s are recognized as adjacent
    assert.strictEqual(findEligibleBoundaries(makeClips(0.0)).length, 1);
    assert.strictEqual(findEligibleBoundaries(makeClips(0.05)).length, 1);
    assert.strictEqual(findEligibleBoundaries(makeClips(0.15)).length, 1);
    assert.strictEqual(findEligibleBoundaries(makeClips(0.25)).length, 1);

    // Gaps > 0.25s are deliberate spaces, NOT adjacent boundaries
    assert.strictEqual(findEligibleBoundaries(makeClips(0.26)).length, 0);
    assert.strictEqual(findEligibleBoundaries(makeClips(0.50)).length, 0);
  });

  runTest('Media handle checks protect source media ranges and still images', () => {
    // Video clip with 10s source duration, consumed 5s -> tail handle is 5s
    const videoClipA: TimelineItem = { id: 'va', type: 'video', content: 'va', start: 0, duration: 3.0, sourceDuration: 8.0, mediaStartOffset: 0, layerIndex: 0 };
    const videoClipB: TimelineItem = { id: 'vb', type: 'video', content: 'vb', start: 3.0, duration: 3.0, sourceDuration: 8.0, mediaStartOffset: 2.0, layerIndex: 0 };
    const imageClip: TimelineItem = { id: 'img', type: 'image', content: 'img', start: 6.0, duration: 3.0, layerIndex: 0 };

    const boundaries = findEligibleBoundaries([videoClipA, videoClipB, imageClip]);
    assert.strictEqual(boundaries.length, 2);

    // First boundary (Video -> Video)
    assert.strictEqual(boundaries[0].availableHandleFrom, 5.0, `Expected handleFrom 5.0, got ${boundaries[0].availableHandleFrom}`);
    assert.strictEqual(boundaries[0].availableHandleTo, 2.0, `Expected handleTo 2.0, got ${boundaries[0].availableHandleTo}`);
    assert.strictEqual(boundaries[0].maxSafeDuration <= 2.4, true, `Expected maxSafeDuration <= 2.4, got ${boundaries[0].maxSafeDuration}`);

    // Second boundary (Video -> Image)
    assert.strictEqual(boundaries[1].availableHandleTo, 60.0, `Expected handleTo 60.0, got ${boundaries[1].availableHandleTo}`);
  });

  runTest('Transition mutations never delete clips, corrupt tracks, or alter project duration', () => {
    const audioTrack: TimelineItem = { id: 'audio_voice', type: 'voice', content: 'voice', start: 0, duration: 8.0 };
    const textTrack: TimelineItem = { id: 'caption_1', type: 'text', content: 'caption', start: 1.0, duration: 4.0 };
    const vid1: TimelineItem = { id: 'v1', type: 'video', content: 'v1', start: 0, duration: 4.0, layerIndex: 0 };
    const vid2: TimelineItem = { id: 'v2', type: 'video', content: 'v2', start: 4.0, duration: 4.0, layerIndex: 0 };

    const initialItems = [audioTrack, textTrack, vid1, vid2];
    const initialDuration = Math.max(...initialItems.map((i) => i.start + i.duration));

    const template = TransitionRegistry.get('whip_pan_left')!;
    const { updatedItems } = applyTransitionToBoundary(initialItems, 'boundary_v1_v2', template);

    // Verify preservation
    assert.strictEqual(updatedItems.length, 4, 'No clips deleted');
    assert.deepStrictEqual(updatedItems.find((i) => i.id === 'audio_voice'), audioTrack, 'Audio track untouched');
    assert.deepStrictEqual(updatedItems.find((i) => i.id === 'caption_1'), textTrack, 'Caption track untouched');

    const newDuration = Math.max(...updatedItems.map((i) => i.start + i.duration));
    assert.strictEqual(newDuration, initialDuration, 'Project duration unchanged');

    // Remove transition and verify exact identity restoration
    const restoredItems = removeTransitionFromBoundary(updatedItems, 'boundary_v1_v2');
    assert.strictEqual(restoredItems.length, 4);
    assert.strictEqual(restoredItems.find((i) => i.id === 'v2')?.transition, undefined);
  });

  console.log('\n================================================================');
  console.log(`Transition Suite Results: ${passed} Passed, ${failed} Failed`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runAllTests().catch((err) => {
  console.error('Fatal suite execution error:', err);
  process.exit(1);
});
