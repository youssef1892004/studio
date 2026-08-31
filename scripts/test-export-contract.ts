/**
 * Pre-Export Snapshot & Progress Contract Test Suite (Phase 3)
 *
 * Verifies:
 * 1. Pre-export snapshot immutability
 * 2. Strict invariant validation before export execution
 * 3. Timeline mutations during export isolation
 * 4. Deterministic frame-based progress tracking
 */

import {
  TimelineNormalizer,
  RenderContractEngine,
  CompositionValidator,
  CanonicalComposition,
} from '../src/lib/composition';
import { TimelineItem } from '../src/lib/types';

function runExportContractTests() {
  console.log('==================================================');
  console.log('MUEJAM PRE-EXPORT SNAPSHOT & CONTRACT SUITE (PHASE 3)');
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

  const items: TimelineItem[] = [
    { id: 'vid_01', type: 'video', content: 'v.mp4', start: 0, duration: 10, layerIndex: 0, url: 'v.mp4' },
    { id: 'text_01', type: 'text', content: 'Intro', start: 1, duration: 4, layerIndex: 1 },
  ];

  const comp = TimelineNormalizer.normalize({
    projectId: 'export_proj_01',
    projectName: 'Export Test Project',
    timelineItems: items,
    fps: 30,
  });

  // 1. Snapshot Creation & Immutability
  const snapshot = RenderContractEngine.createPreExportSnapshot(comp);
  check(snapshot.snapshotId.startsWith('snapshot-'), '1. Snapshot generated with unique ID');
  check(Object.isFrozen(snapshot.composition), '2. Export composition snapshot is frozen');
  check(snapshot.totalFrames === 300, '3. Total frames (10.0s @ 30 FPS = 300) correctly computed');

  // 2. Timeline Mutation Isolation Invariant
  // Simulate user dragging or deleting items while export is running
  items.push({ id: 'vid_new', type: 'video', content: 'new.mp4', start: 5, duration: 5 });
  items[0].duration = 20;

  check(
    snapshot.composition.layers.length === 2 && snapshot.composition.layers[0].durationFrames === 300,
    '4. Invariant: Editing timeline during export DOES NOT mutate the running export snapshot'
  );

  // 3. Frame-Based Progress Tracking
  const startTime = Date.now() - 5000; // 5 seconds elapsed
  const progressState = RenderContractEngine.calculateProgress(150, 300, startTime, 'encoding_video');
  check(progressState.currentFrame === 150 && progressState.totalFrames === 300, '5. Frame progress coordinates preserved');
  check(progressState.progress === 0.5, '6. Progress fraction evaluates to exact 50.0% (0.5)');
  check(progressState.elapsedSeconds >= 4.9, '7. Elapsed seconds calculated accurately');
  check(progressState.estimatedRemainingSeconds !== undefined && progressState.estimatedRemainingSeconds > 0, '8. Estimated remaining seconds estimated reliably');

  // 4. Invalid Composition Rejection
  const invalidComp = {
    ...comp,
    width: -1920, // Corrupted
  };
  let errorCaught = false;
  try {
    RenderContractEngine.createPreExportSnapshot(invalidComp as any);
  } catch (err: any) {
    errorCaught = err.message.includes('Composition validation failed');
  }
  check(errorCaught, '9. Pre-export snapshot explicitly rejects invalid or corrupted composition data');

  console.log('\n==============================================');
  console.log(`EXPORT CONTRACT SUMMARY: ${passed}/${passed + failed} CHECKS PASSED, ${failed} FAILED`);
  console.log('==============================================\n');

  if (failed > 0) process.exit(1);
}

runExportContractTests();
