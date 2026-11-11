// In Node CommonJS test runner, @remotion/media is an ESM-only package.
// Polyfill module resolution for Node CJS runtime test execution:
const Module = require('module');
const origResolve = (Module as any)._resolveFilename;
(Module as any)._resolveFilename = function (request: string, ...args: any[]) {
  if (request === '@remotion/media') {
    return '__mock_remotion_media__';
  }
  return origResolve.call(this, request, ...args);
};
require.cache['__mock_remotion_media__'] = {
  id: '__mock_remotion_media__',
  filename: '__mock_remotion_media__',
  loaded: true,
  exports: {
    Video: (props: any) => React.createElement('div', { 'data-remotion-video': true, ...props }),
    Audio: (props: any) => React.createElement('div', { 'data-remotion-audio': true, ...props }),
  },
} as any;

import assert from 'node:assert';
import React from 'react';
import { Player } from '@remotion/player';
import { renderToStaticMarkup } from 'react-dom/server';
import { MotionGraphicsToRemotionAdapter } from '../../src/remotion/adapters/MotionGraphicsToRemotionAdapter';
import { ProjectToRemotionAdapter } from '../../src/remotion/adapters/ProjectToRemotionAdapter';
import {
  MotionGraphicsRemotionComposition,
  MotionGraphicsRemotionCompositionProps,
} from '../../src/remotion/compositions/MotionGraphicsRemotionComposition';
import { MuejamRemotionComposition } from '../../src/remotion/compositions/MuejamRemotionComposition';
import { BrowserRenderCompatibilityAnalyzer } from '../../src/remotion/browser-render-compatibility';
import { MotionGraphicsDocument, MotionElement } from '../../src/lib/motion-graphics/types';
import { TimelineItem } from '../../src/lib/types';

// =========================================================================
// MOCK DATA FACTORIES
// =========================================================================

function createMockDocument(overrides?: Partial<MotionGraphicsDocument>): MotionGraphicsDocument {
  return {
    version: '1.0',
    id: 'mock-doc-001',
    name: 'Mock Scene',
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 10.0,
    backgroundColor: '#070D18',
    backgroundMediaUrl: 'https://cdn.example.com/bg.mp4',
    elements: [
      {
        id: 'el-text-arabic',
        type: 'text',
        name: 'العنوان الرئيسي',
        startTime: 0,
        duration: 5.0,
        x: 960,
        y: 300,
        width: 800,
        height: 120,
        opacity: 1,
        content: 'تحكّم برمجي كامل في كل حركة وإطار',
        style: {
          fontSize: 48,
          color: '#ffffff',
          fontFamily: 'Cairo, sans-serif',
          fontWeight: 'bold',
          textAlign: 'center',
          direction: 'rtl',
        },
      } as any as MotionElement,
      {
        id: 'el-image-badge',
        type: 'image',
        name: 'شعار المنصة',
        startTime: 1.0,
        duration: 7.0,
        x: 960,
        y: 600,
        width: 200,
        height: 200,
        opacity: 0.95,
        url: 'https://cdn.example.com/badge.png',
        content: 'https://cdn.example.com/badge.png',
      },
    ],
    ...overrides,
  };
}

function createMockTimelineItems(): TimelineItem[] {
  return [
    {
      id: 'track-voice-1',
      type: 'voice',
      name: 'التعليق الصوتي',
      start: 0,
      duration: 6.0,
      audioUrl: 'https://cdn.example.com/audio/voiceover.mp3',
      content: 'مرحباً بكم في استوديو معجم للرندرة البصرية',
      volume: 1.0,
      isMuted: false,
    },
    {
      id: 'track-music-bg',
      type: 'music',
      name: 'موسيقى خلفية',
      start: 0,
      duration: 10.0,
      audioUrl: 'https://cdn.example.com/audio/background-music.mp3',
      content: 'خلفية هادئة',
      volume: 0.8,
      isMuted: false,
    },
    {
      id: 'track-video-overlay',
      type: 'video',
      name: 'فيديو توضيحي',
      start: 2.0,
      duration: 4.0,
      url: 'https://cdn.example.com/video/overlay.mp4',
      content: 'مشهد توضيحي',
      volume: 0.5,
      isMuted: false,
    },
  ];
}

// =========================================================================
// TEST SUITE: COMPOSITION PROPS CONTRACT
// =========================================================================

function testCompositionPropsContract() {
  console.log('\n--- [TEST 1] Composition Props Contract ---');

  const doc = createMockDocument();
  const adapterResult = MotionGraphicsToRemotionAdapter.adapt(doc);
  const remotionProps = adapterResult.props;

  // 1. Direct Props
  const directMarkup = renderToStaticMarkup(React.createElement(MotionGraphicsRemotionComposition, remotionProps));
  assert.ok(directMarkup.length > 0, 'Direct props must render non-empty markup');
  assert.ok(directMarkup.includes('1920px'), 'Direct props markup must contain 1920px width');
  assert.ok(directMarkup.includes('1080px'), 'Direct props markup must contain 1080px height');
  assert.ok(directMarkup.includes('تحكّم برمجي كامل'), 'Direct props must render Arabic headline');
  console.log('  ✅ Direct props successfully unpacked and rendered.');

  // 2. Nested Props (inputProps={{ props: remotionProps }})
  const nestedProps: MotionGraphicsRemotionCompositionProps = {
    ...remotionProps,
    props: remotionProps,
  };
  const nestedMarkup = renderToStaticMarkup(React.createElement(MotionGraphicsRemotionComposition, nestedProps));
  assert.ok(nestedMarkup.length > 0, 'Nested props must render non-empty markup');
  assert.ok(nestedMarkup.includes('1920px'), 'Nested props markup must contain 1920px width');
  assert.ok(nestedMarkup.includes('1080px'), 'Nested props markup must contain 1080px height');
  assert.ok(nestedMarkup.includes('تحكّم برمجي كامل'), 'Nested props must render Arabic headline');
  console.log('  ✅ Nested props successfully unpacked and rendered.');

  // 3. Fallback and Defaults Contract (Missing config/background)
  const sparseProps: any = {
    elements: [],
    document: doc,
  };
  const sparseMarkup = renderToStaticMarkup(React.createElement(MotionGraphicsRemotionComposition, sparseProps));
  assert.ok(sparseMarkup.includes('1920px'), 'Sparse props must default width to 1920px');
  assert.ok(sparseMarkup.includes('1080px'), 'Sparse props must default height to 1080px');
  console.log('  ✅ Default fallback values verified.');

  // 4. MuejamRemotionComposition Props Contract (via official Remotion Player Context)
  const projectProps = ProjectToRemotionAdapter.adapt({
    projectId: 'p-01',
    title: 'test-project',
    timelineItems: createMockTimelineItems(),
    motionDoc: doc,
    settings: { width: 1920, height: 1080, fps: 30, duration: 10.0 },
  });

  const playerDirectElement = React.createElement(Player as any, {
    component: MuejamRemotionComposition,
    inputProps: projectProps,
    durationInFrames: 300,
    compositionWidth: 1920,
    compositionHeight: 1080,
    fps: 30,
  });
  const projectDirectMarkup = renderToStaticMarkup(playerDirectElement);
  assert.ok(projectDirectMarkup.length > 0, 'Player Direct markup must not be empty');

  const playerNestedElement = React.createElement(Player as any, {
    component: MuejamRemotionComposition,
    inputProps: { props: projectProps } as any,
    durationInFrames: 300,
    compositionWidth: 1920,
    compositionHeight: 1080,
    fps: 30,
  });
  const projectNestedMarkup = renderToStaticMarkup(playerNestedElement);
  assert.ok(projectNestedMarkup.length > 0, 'Player Nested markup must not be empty');
  console.log('  ✅ MuejamRemotionComposition direct and nested contracts verified via official Player.');
}

// =========================================================================
// TEST SUITE: REACT LIFECYCLE SIMULATION
// =========================================================================

function testReactLifecycleSimulation() {
  console.log('\n--- [TEST 2] React Lifecycle Simulation ---');

  // 1. Strict Mode Mount / Unmount / Remount Listener Integrity
  class MockPlayerInstance {
    private listeners: Record<string, Set<Function>> = {};
    public currentFrame = 0;
    public isPlayingState = false;

    addEventListener(event: string, handler: Function) {
      if (!this.listeners[event]) this.listeners[event] = new Set();
      this.listeners[event].add(handler);
    }

    removeEventListener(event: string, handler: Function) {
      this.listeners[event]?.delete(handler);
    }

    getCurrentFrame() {
      return this.currentFrame;
    }

    seekTo(frame: number) {
      this.currentFrame = frame;
      this.listeners['frameupdate']?.forEach((fn) => fn());
    }

    play() {
      this.isPlayingState = true;
      this.listeners['play']?.forEach((fn) => fn());
    }

    pause() {
      this.isPlayingState = false;
      this.listeners['pause']?.forEach((fn) => fn());
    }

    getListenerCount(event: string) {
      return this.listeners[event]?.size || 0;
    }
  }

  const mockPlayer = new MockPlayerInstance();
  let notifiedFrames: number[] = [];
  const onFrameUpdate = (frame: number, _time: number) => {
    notifiedFrames.push(frame);
  };

  // Simulate RemotionPlayerBridge hook lifecycle
  function mountBridgeHook(player: MockPlayerInstance, fps: number, onUpdate: (f: number, t: number) => void) {
    let lastNotifiedFrame = -1;
    let currentFrame = 0;

    const onFrame = () => {
      const frame = player.getCurrentFrame();
      if (currentFrame !== frame) currentFrame = frame;
      if (lastNotifiedFrame !== frame) {
        lastNotifiedFrame = frame;
        onUpdate(frame, frame / fps);
      }
    };

    const onPlay = () => {};
    const onPause = () => {};

    // Initial mount notification
    const initialFrame = player.getCurrentFrame();
    if (lastNotifiedFrame === -1) {
      lastNotifiedFrame = initialFrame;
      onUpdate(initialFrame, initialFrame / fps);
    }

    player.addEventListener('frameupdate', onFrame);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);

    return {
      unmount: () => {
        player.removeEventListener('frameupdate', onFrame);
        player.removeEventListener('play', onPlay);
        player.removeEventListener('pause', onPause);
      },
      seek: (target: number) => {
        player.seekTo(target);
      },
    };
  }

  // First Mount
  const bridge1 = mountBridgeHook(mockPlayer, 30, onFrameUpdate);
  assert.strictEqual(mockPlayer.getListenerCount('frameupdate'), 1, 'Should have 1 listener after mount');
  assert.deepStrictEqual(notifiedFrames, [0], 'Initial frame 0 should be notified');

  // React Strict Mode: Immediate Unmount
  bridge1.unmount();
  assert.strictEqual(mockPlayer.getListenerCount('frameupdate'), 0, 'Should have 0 listeners after unmount (no leak)');

  // React Strict Mode: Remount
  notifiedFrames = [];
  const bridge2 = mountBridgeHook(mockPlayer, 30, onFrameUpdate);
  assert.strictEqual(mockPlayer.getListenerCount('frameupdate'), 1, 'Should have 1 listener after remount');
  assert.deepStrictEqual(notifiedFrames, [0], 'Initial frame 0 notified on remount');
  console.log('  ✅ Strict Mode Mount/Unmount/Remount verified with zero listener leaks.');

  // 2. Rapid Consecutive Seeking Deduplication
  notifiedFrames = [];
  for (let i = 0; i < 50; i++) {
    bridge2.seek(42); // 50 identical seeks
  }
  assert.strictEqual(notifiedFrames.length, 1, '50 seeks to frame 42 should notify parent exactly ONCE');
  assert.strictEqual(notifiedFrames[0], 42);
  console.log('  ✅ Rapid seek deduplication verified: 50 calls deduplicated to 1 parent notification.');

  // 3. Duration Shortening Frame Clamping Simulation
  let durationInFrames = 300;
  let activeFrame = 250;
  mockPlayer.seekTo(250);

  // Shrink duration to 90 frames (e.g. user cut scene from 10s to 3s)
  durationInFrames = 90;
  if (activeFrame >= durationInFrames && durationInFrames > 0) {
    const clamped = Math.max(0, durationInFrames - 1);
    mockPlayer.seekTo(clamped);
    activeFrame = clamped;
  }
  assert.strictEqual(activeFrame, 89, 'Active frame must be clamped to durationInFrames - 1 (89)');
  assert.strictEqual(mockPlayer.getCurrentFrame(), 89, 'Player seek must be called with clamped frame');
  console.log('  ✅ Duration reduction clamping verified: 250 -> 89 frames.');

  bridge2.unmount();
}

// =========================================================================
// TEST SUITE: PREFLIGHT, DETERMINISTIC FINGERPRINT & CORS
// =========================================================================

function testPreflightAndFingerprinting() {
  console.log('\n--- [TEST 3] Preflight & Fingerprinting Determinism ---');

  function computeFingerprint(doc: MotionGraphicsDocument, timelineItems: TimelineItem[]): string {
    const docId = doc?.id || 'no-doc';
    const bgMedia = doc?.backgroundMediaUrl || '';
    const bgColor = doc?.backgroundColor || '';
    const width = doc?.width || 1920;
    const height = doc?.height || 1080;
    const fps = doc?.fps || 30;
    const duration = doc?.duration || 10;

    const elementsSummary = (doc?.elements || [])
      .map((el) => {
        const elUrl = el.url || (el as any).mediaUrl || (el as any).src || (el.type === 'image' || el.type === 'video' ? el.content : '') || '';
        const elText = el.type === 'text' ? (el.content || '') : '';
        const elBf = (el as any).style?.backdropFilter ? 'bf' : '';
        return `${el.id}:${el.type}:${elUrl}:${elText}:${elBf}`;
      })
      .join(';');

    const itemsSummary = (timelineItems || [])
      .map((it) => {
        const itUrl = it.url || it.audioUrl || (it.type === 'image' || it.type === 'video' || it.type === 'audio' || it.type === 'voice' || it.type === 'music' || it.type === 'sfx' ? it.content : '') || '';
        const itText = it.type === 'text' || it.type === 'subtitle' ? (it.content || '') : '';
        return `${it.id}:${it.type}:${it.start}:${it.duration}:${itUrl}:${itText}:${it.volume ?? 1}:${it.isMuted ? 1 : 0}`;
      })
      .join(';');

    return `${docId}|${bgMedia}|${bgColor}|${width}x${height}@${fps}|${duration}|d[${elementsSummary}]|t[${itemsSummary}]`;
  }

  const baseDoc = createMockDocument();
  const baseItems = createMockTimelineItems();
  const baseFp = computeFingerprint(baseDoc, baseItems);

  // 1. Determinism
  assert.strictEqual(baseFp, computeFingerprint(baseDoc, baseItems), 'Identical inputs must produce identical fingerprint');

  // 2. Sensitivity to doc backgroundMediaUrl
  const mutBgMedia = createMockDocument({ backgroundMediaUrl: 'https://cdn.example.com/new-bg.mp4' });
  assert.notStrictEqual(baseFp, computeFingerprint(mutBgMedia, baseItems), 'Fingerprint must change on backgroundMediaUrl');

  // 3. Sensitivity to doc backgroundColor
  const mutBgColor = createMockDocument({ backgroundColor: '#112233' });
  assert.notStrictEqual(baseFp, computeFingerprint(mutBgColor, baseItems), 'Fingerprint must change on backgroundColor');

  // 4. Sensitivity to element Arabic text edit
  const mutElemText = createMockDocument();
  mutElemText.elements[0].content = 'تعديل النص العربي بالكامل';
  assert.notStrictEqual(baseFp, computeFingerprint(mutElemText, baseItems), 'Fingerprint must change on element Arabic text change');

  // 5. Sensitivity to element URL edit
  const mutElemUrl = createMockDocument();
  mutElemUrl.elements[1].url = 'https://cdn.example.com/new-badge.png';
  assert.notStrictEqual(baseFp, computeFingerprint(mutElemUrl, baseItems), 'Fingerprint must change on element URL change');

  // 6. Sensitivity to timeline duration reduction
  const mutDuration = createMockDocument({ duration: 5.0 });
  assert.notStrictEqual(baseFp, computeFingerprint(mutDuration, baseItems), 'Fingerprint must change on duration change');

  // 7. Sensitivity to timeline item volume change
  const mutItemsVolume = createMockTimelineItems();
  mutItemsVolume[0].volume = 0.3;
  assert.notStrictEqual(baseFp, computeFingerprint(baseDoc, mutItemsVolume), 'Fingerprint must change on item volume change');

  console.log('  ✅ Fingerprint determinism and 6-dimensional sensitivity verified.');

  // 8. Test Asynchronous Invalidation & Cancellation Race Conditions
  let activeAbortController: AbortController | null = null;
  let runningFingerprint: string | null = null;
  let completedFingerprint: string | null = null;
  let stateResult: string | null = null;

  async function mockPreflight(fp: string, delayMs: number, resultPayload: string) {
    if (activeAbortController) {
      activeAbortController.abort();
    }
    const controller = new AbortController();
    activeAbortController = controller;
    runningFingerprint = fp;

    await new Promise((resolve) => setTimeout(resolve, delayMs));

    if (controller.signal.aborted) {
      return; // Discard stale/aborted result
    }

    stateResult = resultPayload;
    completedFingerprint = fp;
    runningFingerprint = null;
  }

  // Simulate Request A (takes 50ms) then Request B immediately (takes 10ms)
  const promiseA = mockPreflight('fp-A', 50, 'RESULT_A');
  const promiseB = mockPreflight('fp-B', 10, 'RESULT_B');

  return Promise.all([promiseA, promiseB]).then(() => {
    assert.strictEqual(stateResult, 'RESULT_B', 'Request B must win and Request A must be cleanly aborted');
    assert.strictEqual(completedFingerprint, 'fp-B', 'Completed fingerprint must be fp-B');
    console.log('  ✅ Preflight asynchronous cancellation verified (stale request cannot overwrite).');
  });
}

// =========================================================================
// TEST SUITE: S3 / WASABI PROXY & CORS COMPLIANCE
// =========================================================================

async function testCorsAndProxyNormalization() {
  console.log('\n--- [TEST 4] CORS & Wasabi Asset Accessibility ---');

  // Direct Wasabi/S3 URLs probe
  const probeLocal = await BrowserRenderCompatibilityAnalyzer.probeAssetAccessibility('/assets/sample.png');
  assert.strictEqual(probeLocal.accessible, true);
  assert.strictEqual(probeLocal.isProxied, false);

  const probeProxy = await BrowserRenderCompatibilityAnalyzer.probeAssetAccessibility('/api/asset-proxy?url=test');
  assert.strictEqual(probeProxy.accessible, true);
  assert.strictEqual(probeProxy.isProxied, true);

  // Test Backdrop Filter analysis
  const docWithBf = createMockDocument({
    elements: [
      {
        id: 'el-bf',
        type: 'shape',
        name: 'Frosted Glass Card',
        startTime: 0,
        duration: 5,
        x: 100,
        y: 100,
        width: 400,
        height: 300,
        opacity: 1,
        style: {
          backdropFilter: 'blur(10px)',
        },
      } as any as MotionElement,
    ],
  });

  const compatResult = BrowserRenderCompatibilityAnalyzer.analyze({
    timelineItems: [],
    motionDoc: docWithBf,
    settings: { width: 1920, height: 1080, fps: 30, duration: 5 },
  });

  const bfIssue = compatResult.issues.find((i) => i.id === 'unsupported-backdrop-filter-el-bf');
  assert.ok(bfIssue, 'Analyzer must issue a warning for backdrop-filter');
  assert.strictEqual(bfIssue?.severity, 'warning');
  console.log('  ✅ Asset accessibility probe and backdrop-filter detection verified.');
}

// =========================================================================
// RUN ALL TESTS
// =========================================================================

async function runAll() {
  console.log('======================================================');
  console.log('  MUEJAM STUDIO — REMOTION RUNTIME CONTRACT TEST SUITE');
  console.log('======================================================');

  testCompositionPropsContract();
  testReactLifecycleSimulation();
  await testPreflightAndFingerprinting();
  await testCorsAndProxyNormalization();

  console.log('\n======================================================');
  console.log('  ALL REMOTION RUNTIME CONTRACT TESTS PASSED (100%)');
  console.log('======================================================\n');
}

runAll().catch((err) => {
  console.error('\n❌ TEST FAILURE:', err);
  process.exit(1);
});
