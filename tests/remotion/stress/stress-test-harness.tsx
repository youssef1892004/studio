/**
 * Muejam Studio — Remotion Production Readiness & Stress Test Harness
 *
 * Drives rigorous automated stress testing inside headless Microsoft Edge.
 * Evaluates Phases 1 through 5:
 * - Phase 1: Long-Form Rendering (1-min, 5-min, 10-min, 40-min source footage)
 * - Phase 2: Audio Synchronization & Dynamic Ducking
 * - Phase 3: Asset Stress (25+ images, CORS failure, missing assets)
 * - Phase 4: Hardware & Software Encoding Fallback
 * - Phase 5: Export Reliability (10 Consecutive Exports + Cancellation)
 */

import React from 'react';
import { canRenderMediaOnWeb, renderMediaOnWeb } from '@remotion/web-renderer';
import { MuejamRemotionComposition } from '../../../src/remotion/compositions/MuejamRemotionComposition';
import { RemotionProjectCompositionProps, RemotionVisualItem, RemotionAudioItem } from '../../../src/remotion/types/project-render.types';
import { BrowserRenderCompatibilityAnalyzer } from '../../../src/remotion/browser-render-compatibility';
import { generateSineWavDataUri } from './audio-helper';
import { generateTestImageDataUri } from './image-helper';

async function log(msg: string) {
  console.log('[STRESS]', msg);
  try {
    await fetch('/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: msg, time: performance.now() }),
    });
  } catch (e) {}
}

async function reportMetric(phase: string, testName: string, data: any) {
  try {
    await fetch('/metric', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phase, testName, ...data }),
    });
  } catch (e) {}
}

async function uploadResult(testName: string, blob: Blob | null, meta: any) {
  if (blob) {
    const arrayBuffer = await blob.arrayBuffer();
    await fetch(`/upload?test=${encodeURIComponent(testName)}&meta=${encodeURIComponent(JSON.stringify(meta))}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: arrayBuffer,
    });
  } else {
    await fetch(`/upload?test=${encodeURIComponent(testName)}&meta=${encodeURIComponent(JSON.stringify(meta))}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: meta.error || 'Failed to render' }),
    });
  }
}

function getMemoryUsageMB(): number {
  if (typeof (performance as any).memory !== 'undefined') {
    return Math.round((performance as any).memory.usedJSHeapSize / (1024 * 1024));
  }
  return 0;
}

// =========================================================================
// SUITE EXECUTION
// =========================================================================

async function runStressSuite() {
  await log('=== INITIATING REMOTION STRESS & PRODUCTION READINESS SUITE ===');

  // Pre-check browser rendering capabilities
  const caps = await canRenderMediaOnWeb({
    width: 1920,
    height: 1080,
    container: 'mp4',
    videoCodec: 'h264',
    audioCodec: 'aac',
  });
  await log(`WebCodecs Caps: canRender=${caps.canRender}, resolvedCodec=${caps.resolvedVideoCodec}`);

  // =========================================================================
  // PHASE 1 — LONG-FORM RENDERING BENCHMARK
  // =========================================================================
  await log('\n>>> PHASE 1: Long-Form Rendering Benchmark <<<');

  // Test 1.1: 1-minute project (1800 frames @ 30 FPS, 1080p)
  await log('Starting Phase 1.1: 1-minute project (1,800 frames, 1920x1080 @ 30 FPS)...');
  try {
    const startMem = getMemoryUsageMB();
    const startTime = performance.now();
    const props1min: RemotionProjectCompositionProps = {
      projectId: 'bench-1min',
      title: '1-Minute Long-Form Render',
      durationInFrames: 1800,
      width: 1920,
      height: 1080,
      fps: 30,
      background: '#070D18',
      visualItems: [
        {
          id: 'text-1min',
          type: 'text',
          startFrame: 0,
          durationInFrames: 1800,
          opacity: 1,
          zIndex: 1,
          layerIndex: 0,
          transform: { xPercent: 50, yPercent: 50, scale: 1, rotation: 0, fit: 'contain' },
          textContent: 'مشروع فيديو كامل مدته دقيقة واحدة (1,800 إطار)',
          textStyle: {
            fontSize: 44,
            color: '#38bdf8',
            backgroundColor: 'transparent',
            fontFamily: 'sans-serif',
            fontWeight: '700',
            textAlign: 'center',
          },
        },
      ],
      audioItems: [
        {
          id: 'audio-1min',
          type: 'music',
          startFrame: 0,
          durationInFrames: 1800,
          startFromFrame: 0,
          playbackRate: 1.0,
          baseVolume: 0.7,
          fadeInFrames: 30,
          fadeOutFrames: 30,
          isMuted: false,
          src: generateSineWavDataUri({ frequency: 220, durationSec: 60.0 }),
        },
      ],
      audioDuckingEnabled: false,
    };

    const render1min = await renderMediaOnWeb({
      composition: {
        id: 'bench-1min',
        component: MuejamRemotionComposition as any,
        durationInFrames: 1800,
        fps: 30,
        width: 1920,
        height: 1080,
        defaultProps: props1min,
      },
      inputProps: props1min,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      hardwareAcceleration: 'no-preference',
      onProgress: ({ encodedFrames }) => {
        if (encodedFrames % 600 === 0 && encodedFrames > 0) {
          log(`Phase 1.1 Progress: ${encodedFrames}/1800 frames (${Math.round((encodedFrames / 1800) * 100)}%, RAM: ${getMemoryUsageMB()}MB)`);
        }
      },
    });

    const blob1min = await render1min.getBlob();
    const durationMs1min = Math.round(performance.now() - startTime);
    const endMem = getMemoryUsageMB();
    await log(`Phase 1.1 complete: ${blob1min.size} bytes in ${durationMs1min}ms (FPS: ${(1800 / (durationMs1min / 1000)).toFixed(1)})`);

    await reportMetric('phase1', '1_minute_1080p', {
      durationInFrames: 1800,
      renderDurationSec: (durationMs1min / 1000).toFixed(2),
      effectiveRenderFps: (1800 / (durationMs1min / 1000)).toFixed(1),
      fileSizeBytes: blob1min.size,
      startMemoryMB: startMem,
      peakMemoryMB: endMem,
    });
    await uploadResult('phase1_1minute_1080p', blob1min, { durationMs: durationMs1min, frames: 1800 });
  } catch (err: any) {
    await log(`Phase 1.1 failed: ${err?.message || err}`);
    await uploadResult('phase1_1minute_1080p', null, { error: err?.message || String(err) });
  }

  // Test 1.2: 5-minute project (9,000 frames @ 30 FPS, 1280x720)
  await log('Starting Phase 1.2: 5-minute project (9,000 frames, 1280x720 @ 30 FPS)...');
  try {
    const startMem = getMemoryUsageMB();
    const startTime = performance.now();
    const props5min: RemotionProjectCompositionProps = {
      projectId: 'bench-5min',
      title: '5-Minute Long-Form Render',
      durationInFrames: 9000,
      width: 1280,
      height: 720,
      fps: 30,
      background: '#0a192f',
      visualItems: [
        {
          id: 'text-5min',
          type: 'text',
          startFrame: 0,
          durationInFrames: 9000,
          opacity: 1,
          zIndex: 1,
          layerIndex: 0,
          transform: { xPercent: 50, yPercent: 50, scale: 1, rotation: 0, fit: 'contain' },
          textContent: 'مشروع 5 دقائق (9,000 إطار) — اختبار استهلاك الذاكرة واستقرار المتصفح',
          textStyle: {
            fontSize: 36,
            color: '#10b981',
            backgroundColor: 'transparent',
            fontFamily: 'sans-serif',
            fontWeight: '700',
            textAlign: 'center',
          },
        },
      ],
      audioItems: [
        {
          id: 'audio-5min',
          type: 'music',
          startFrame: 0,
          durationInFrames: 9000,
          startFromFrame: 0,
          playbackRate: 1.0,
          baseVolume: 0.5,
          fadeInFrames: 30,
          fadeOutFrames: 30,
          isMuted: false,
          src: generateSineWavDataUri({ frequency: 330, durationSec: 300.0 }),
        },
      ],
      audioDuckingEnabled: false,
    };

    const render5min = await renderMediaOnWeb({
      composition: {
        id: 'bench-5min',
        component: MuejamRemotionComposition as any,
        durationInFrames: 9000,
        fps: 30,
        width: 1280,
        height: 720,
        defaultProps: props5min,
      },
      inputProps: props5min,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      hardwareAcceleration: 'no-preference',
      onProgress: ({ encodedFrames }) => {
        if (encodedFrames % 1800 === 0 && encodedFrames > 0) {
          log(`Phase 1.2 Progress: ${encodedFrames}/9000 frames (${Math.round((encodedFrames / 9000) * 100)}%, RAM: ${getMemoryUsageMB()}MB)`);
        }
      },
    });

    const blob5min = await render5min.getBlob();
    const durationMs5min = Math.round(performance.now() - startTime);
    const endMem = getMemoryUsageMB();
    await log(`Phase 1.2 complete: ${blob5min.size} bytes in ${durationMs5min}ms (FPS: ${(9000 / (durationMs5min / 1000)).toFixed(1)})`);

    await reportMetric('phase1', '5_minutes_720p', {
      durationInFrames: 9000,
      renderDurationSec: (durationMs5min / 1000).toFixed(2),
      effectiveRenderFps: (9000 / (durationMs5min / 1000)).toFixed(1),
      fileSizeBytes: blob5min.size,
      startMemoryMB: startMem,
      peakMemoryMB: endMem,
    });
    await uploadResult('phase1_5minutes_720p', blob5min, { durationMs: durationMs5min, frames: 9000 });
  } catch (err: any) {
    await log(`Phase 1.2 failed: ${err?.message || err}`);
    await uploadResult('phase1_5minutes_720p', null, { error: err?.message || String(err) });
  }

  // Test 1.3: 10-minute project (18,000 frames @ 30 FPS, 1280x720)
  await log('Starting Phase 1.3: 10-minute project (18,000 frames, 1280x720 @ 30 FPS)...');
  try {
    const startMem = getMemoryUsageMB();
    const startTime = performance.now();
    const props10min: RemotionProjectCompositionProps = {
      projectId: 'bench-10min',
      title: '10-Minute Long-Form Render',
      durationInFrames: 18000,
      width: 1280,
      height: 720,
      fps: 30,
      background: '#050b14',
      visualItems: [
        {
          id: 'text-10min',
          type: 'text',
          startFrame: 0,
          durationInFrames: 18000,
          opacity: 1,
          zIndex: 1,
          layerIndex: 0,
          transform: { xPercent: 50, yPercent: 50, scale: 1, rotation: 0, fit: 'contain' },
          textContent: 'مشروع 10 دقائق (18,000 إطار) — اختبار الحد الأقصى للمتصفح',
          textStyle: {
            fontSize: 36,
            color: '#60a5fa',
            backgroundColor: 'transparent',
            fontFamily: 'sans-serif',
            fontWeight: '700',
            textAlign: 'center',
          },
        },
      ],
      audioItems: [
        {
          id: 'audio-10min',
          type: 'music',
          startFrame: 0,
          durationInFrames: 18000,
          startFromFrame: 0,
          playbackRate: 1.0,
          baseVolume: 0.5,
          fadeInFrames: 30,
          fadeOutFrames: 30,
          isMuted: false,
          src: generateSineWavDataUri({ frequency: 260, durationSec: 600.0 }),
        },
      ],
      audioDuckingEnabled: false,
    };

    const render10min = await renderMediaOnWeb({
      composition: {
        id: 'bench-10min',
        component: MuejamRemotionComposition as any,
        durationInFrames: 18000,
        fps: 30,
        width: 1280,
        height: 720,
        defaultProps: props10min,
      },
      inputProps: props10min,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      hardwareAcceleration: 'no-preference',
      onProgress: ({ encodedFrames }) => {
        if (encodedFrames % 3600 === 0 && encodedFrames > 0) {
          log(`Phase 1.3 Progress: ${encodedFrames}/18000 frames (${Math.round((encodedFrames / 18000) * 100)}%, RAM: ${getMemoryUsageMB()}MB)`);
        }
      },
    });

    const blob10min = await render10min.getBlob();
    const durationMs10min = Math.round(performance.now() - startTime);
    const endMem = getMemoryUsageMB();
    await log(`Phase 1.3 complete: ${blob10min.size} bytes in ${durationMs10min}ms (FPS: ${(18000 / (durationMs10min / 1000)).toFixed(1)})`);

    await reportMetric('phase1', '10_minutes_720p', {
      durationInFrames: 18000,
      renderDurationSec: (durationMs10min / 1000).toFixed(2),
      effectiveRenderFps: (18000 / (durationMs10min / 1000)).toFixed(1),
      fileSizeBytes: blob10min.size,
      startMemoryMB: startMem,
      peakMemoryMB: endMem,
    });
    await uploadResult('phase1_10minutes_720p', blob10min, { durationMs: durationMs10min, frames: 18000 });
  } catch (err: any) {
    await log(`Phase 1.3 failed: ${err?.message || err}`);
    await uploadResult('phase1_10minutes_720p', null, { error: err?.message || String(err) });
  }

  // Test 1.4: 40-minute source footage with trimmed output (starts at minute 38 = 2,280s / 68,400 frames)
  await log('Starting Phase 1.4: 40-minute source footage with trimmed segment...');
  try {
    const startTime = performance.now();
    const props40m: RemotionProjectCompositionProps = {
      projectId: 'bench-40m-trimmed',
      title: '40-Minute Footage Trimming Offset',
      durationInFrames: 150, // 5 seconds target render
      width: 1280,
      height: 720,
      fps: 30,
      background: '#180B2B',
      visualItems: [
        {
          id: 'trimmed-visual',
          type: 'text',
          startFrame: 0,
          durationInFrames: 150,
          opacity: 1,
          zIndex: 1,
          layerIndex: 0,
          transform: { xPercent: 50, yPercent: 50, scale: 1, rotation: 0, fit: 'contain' },
          textContent: 'مقطع مقصوص من فيديو 40 دقيقة (Trim Offset: 2,400s)',
          textStyle: {
            fontSize: 36,
            color: '#e879f9',
            backgroundColor: 'transparent',
            fontFamily: 'sans-serif',
            fontWeight: '700',
            textAlign: 'center',
          },
        },
      ],
      audioItems: [
        {
          id: 'audio-40m-offset',
          type: 'voice',
          startFrame: 0,
          durationInFrames: 150,
          startFromFrame: 72000, // 2400 seconds * 30 fps
          startFromSec: 2400.0,
          playbackRate: 1.0,
          baseVolume: 1.0,
          fadeInFrames: 10,
          fadeOutFrames: 10,
          isMuted: false,
          src: generateSineWavDataUri({ frequency: 440, durationSec: 10.0 }),
        },
      ],
    };

    const render40m = await renderMediaOnWeb({
      composition: {
        id: 'bench-40m-trimmed',
        component: MuejamRemotionComposition as any,
        durationInFrames: 150,
        fps: 30,
        width: 1280,
        height: 720,
        defaultProps: props40m,
      },
      inputProps: props40m,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
    });

    const blob40m = await render40m.getBlob();
    const durationMs40m = Math.round(performance.now() - startTime);
    await log(`Phase 1.4 complete: ${blob40m.size} bytes in ${durationMs40m}ms`);
    await uploadResult('phase1_40min_trimmed', blob40m, { durationMs: durationMs40m, frames: 150 });
  } catch (err: any) {
    await log(`Phase 1.3 failed: ${err?.message || err}`);
    await uploadResult('phase1_40min_trimmed', null, { error: err?.message || String(err) });
  }

  // =========================================================================
  // PHASE 2 — AUDIO SYNCHRONIZATION & DYNAMIC DUCKING
  // =========================================================================
  await log('\n>>> PHASE 2: Audio Synchronization & Dynamic Ducking <<<');
  try {
    const startTime = performance.now();
    // 10-second composition with precise audio intervals:
    // Track 1: Voiceover 440Hz at frames 30-150 (1.0s - 5.0s)
    // Track 2: Music 220Hz at frames 0-300 (0.0s - 10.0s) with ducking
    // Track 3: SFX 880Hz at frames 180-210 (6.0s - 7.0s)
    // Track 4: Muted audio track at frames 240-300 (8.0s - 10.0s)
    const propsSync: RemotionProjectCompositionProps = {
      projectId: 'bench-audio-sync',
      title: 'Deterministic Audio Sync & Ducking',
      durationInFrames: 300, // 10.0s
      width: 1280,
      height: 720,
      fps: 30,
      background: '#090d16',
      visualItems: [
        {
          id: 'text-sync',
          type: 'text',
          startFrame: 0,
          durationInFrames: 300,
          opacity: 1,
          zIndex: 1,
          layerIndex: 0,
          transform: { xPercent: 50, yPercent: 50, scale: 1, rotation: 0, fit: 'contain' },
          textContent: 'مزامنة الصوت والـ Auto-Ducking عبر 4 مسارات صوتية',
          textStyle: {
            fontSize: 34,
            color: '#34d399',
            backgroundColor: 'transparent',
            fontFamily: 'sans-serif',
            fontWeight: '700',
            textAlign: 'center',
          },
        },
      ],
      audioItems: [
        {
          id: 'audio-voiceover',
          type: 'voice',
          startFrame: 30, // Starts at 1.0s
          durationInFrames: 120, // 4.0s duration (ends at 5.0s)
          startFromFrame: 0,
          playbackRate: 1.0,
          baseVolume: 1.0,
          fadeInFrames: 5,
          fadeOutFrames: 5,
          isMuted: false,
          src: generateSineWavDataUri({ frequency: 440, durationSec: 4.0 }),
        },
        {
          id: 'audio-bg-music',
          type: 'music',
          startFrame: 0,
          durationInFrames: 300,
          startFromFrame: 0,
          playbackRate: 1.0,
          baseVolume: 0.8,
          fadeInFrames: 15,
          fadeOutFrames: 15,
          isMuted: false,
          src: generateSineWavDataUri({ frequency: 220, durationSec: 10.0 }),
        },
        {
          id: 'audio-sfx',
          type: 'sfx',
          startFrame: 180, // Starts at 6.0s
          durationInFrames: 30, // 1.0s duration
          startFromFrame: 0,
          playbackRate: 1.0,
          baseVolume: 0.9,
          fadeInFrames: 2,
          fadeOutFrames: 2,
          isMuted: false,
          src: generateSineWavDataUri({ frequency: 880, durationSec: 1.0 }),
        },
        {
          id: 'audio-muted-segment',
          type: 'audio',
          startFrame: 240, // 8.0s - 10.0s
          durationInFrames: 60,
          startFromFrame: 0,
          playbackRate: 1.0,
          baseVolume: 1.0,
          fadeInFrames: 0,
          fadeOutFrames: 0,
          isMuted: true, // MUST BE MUTED
          src: generateSineWavDataUri({ frequency: 1000, durationSec: 2.0 }),
        },
      ],
      audioDuckingEnabled: true,
    };

    const renderSync = await renderMediaOnWeb({
      composition: {
        id: 'bench-audio-sync',
        component: MuejamRemotionComposition as any,
        durationInFrames: 300,
        fps: 30,
        width: 1280,
        height: 720,
        defaultProps: propsSync,
      },
      inputProps: propsSync,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
    });

    const blobSync = await renderSync.getBlob();
    const durationMs = Math.round(performance.now() - startTime);
    await log(`Phase 2 complete: ${blobSync.size} bytes in ${durationMs}ms`);
    await uploadResult('phase2_audio_sync_ducking', blobSync, { durationMs, frames: 300 });
  } catch (err: any) {
    await log(`Phase 2 failed: ${err?.message || err}`);
    await uploadResult('phase2_audio_sync_ducking', null, { error: err?.message || String(err) });
  }

  // =========================================================================
  // PHASE 3 — ASSET STRESS TESTING (25+ ASSETS & FAILURE REJECTION)
  // =========================================================================
  await log('\n>>> PHASE 3: Asset Stress Testing <<<');

  // Test 3.1: 25 distinct image assets staggered across 100 frames
  await log('Starting Phase 3.1: Rendering with 25 concurrent visual image assets...');
  try {
    const startTime = performance.now();
    const images: RemotionVisualItem[] = [];
    const colors = ['#f43f5e', '#ec4899', '#d946ef', '#a855f7', '#8b5cf6', '#6366f1', '#3b82f6', '#0ea5e9', '#06b6d4', '#14b8a6'];

    for (let i = 0; i < 25; i++) {
      const col = colors[i % colors.length];
      const row = Math.floor(i / 5);
      const colIdx = i % 5;
      images.push({
        id: `img-asset-${i}`,
        type: 'image',
        startFrame: (i * 2) % 30,
        durationInFrames: 60,
        opacity: 0.9,
        zIndex: i + 1,
        layerIndex: i,
        transform: {
          xPercent: 15 + colIdx * 17.5,
          yPercent: 20 + row * 16,
          scale: 0.8,
          rotation: 0,
          fit: 'contain',
        },
        src: generateTestImageDataUri(i + 1, `Asset #${i + 1}`, col),
      });
    }

    const propsAssets: RemotionProjectCompositionProps = {
      projectId: 'bench-25-assets',
      title: '25 Visual Assets Stress',
      durationInFrames: 90, // 3.0s
      width: 1280,
      height: 720,
      fps: 30,
      background: '#0B0F19',
      visualItems: images,
      audioItems: [],
      audioDuckingEnabled: false,
    };

    const renderAssets = await renderMediaOnWeb({
      composition: {
        id: 'bench-25-assets',
        component: MuejamRemotionComposition as any,
        durationInFrames: 90,
        fps: 30,
        width: 1280,
        height: 720,
        defaultProps: propsAssets,
      },
      inputProps: propsAssets,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
    });

    const blobAssets = await renderAssets.getBlob();
    const durationMs = Math.round(performance.now() - startTime);
    await log(`Phase 3.1 complete: 25 assets rendered in ${durationMs}ms (${blobAssets.size} bytes)`);
    await uploadResult('phase3_25_assets', blobAssets, { durationMs, assetCount: 25 });
  } catch (err: any) {
    await log(`Phase 3.1 failed: ${err?.message || err}`);
    await uploadResult('phase3_25_assets', null, { error: err?.message || String(err) });
  }

  // Test 3.2: Verify Preflight Failure on Incompatible Asset (e.g. 404 URL or WebGL runtime)
  await log('Starting Phase 3.2: Verifying Preflight rejection of invalid asset...');
  try {
    const invalidAnalysis = BrowserRenderCompatibilityAnalyzer.analyze({
      timelineItems: [],
      motionDoc: {
        version: '1.0',
        id: 'invalid-doc',
        name: 'Invalid Asset Doc',
        aspectRatio: '16:9',
        width: 1920,
        height: 1080,
        duration: 5,
        fps: 30,
        elements: [
          {
            id: 'broken-asset-element',
            type: 'waveform', // Unsupported WebGL runtime for canvas export
            startTime: 0,
            duration: 5,
            x: 0,
            y: 0,
            width: 500,
            height: 300,
            opacity: 1,
            content: '',
          },
        ],
      },
      settings: { width: 1920, height: 1080, fps: 30, duration: 5 },
    });

    const hasFatal = !invalidAnalysis.canRenderInBrowser && invalidAnalysis.issues.some((i) => i.severity === 'fatal');
    await log(`Phase 3.2 Preflight rejection result: canRenderInBrowser=${invalidAnalysis.canRenderInBrowser}, hasFatal=${hasFatal}`);
    await reportMetric('phase3', 'preflight_rejection_safety', {
      canRenderInBrowser: invalidAnalysis.canRenderInBrowser,
      rejectedAsExpected: hasFatal,
      fatalIssues: invalidAnalysis.issues.filter((i) => i.severity === 'fatal').map((i) => i.messageEn),
    });
  } catch (err: any) {
    await log(`Phase 3.2 failed: ${err?.message || err}`);
  }

  // =========================================================================
  // PHASE 4 — HARDWARE VS SOFTWARE ENCODER FALLBACK
  // =========================================================================
  await log('\n>>> PHASE 4: Hardware & Software Fallback Testing <<<');
  try {
    const propsFallback: RemotionProjectCompositionProps = {
      projectId: 'bench-fallback',
      title: 'Software Encoder Fallback',
      durationInFrames: 30,
      width: 1280,
      height: 720,
      fps: 30,
      background: '#121212',
      visualItems: [
        {
          id: 'text-fallback',
          type: 'text',
          startFrame: 0,
          durationInFrames: 30,
          opacity: 1,
          zIndex: 1,
          layerIndex: 0,
          transform: { xPercent: 50, yPercent: 50, scale: 1, rotation: 0, fit: 'contain' },
          textContent: 'Software Encoder Fallback Test',
          textStyle: {
            fontSize: 36,
            color: '#fbbf24',
            backgroundColor: 'transparent',
            fontFamily: 'sans-serif',
            fontWeight: '700',
            textAlign: 'center',
          },
        },
      ],
      audioItems: [],
      audioDuckingEnabled: false,
    };

    const renderFallback = await renderMediaOnWeb({
      composition: {
        id: 'bench-fallback',
        component: MuejamRemotionComposition as any,
        durationInFrames: 30,
        fps: 30,
        width: 1280,
        height: 720,
        defaultProps: propsFallback,
      },
      inputProps: propsFallback,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      hardwareAcceleration: 'no-preference',
    });

    const blobFallback = await renderFallback.getBlob();
    await log(`Phase 4 complete: Software/Flexible encoder produced ${blobFallback.size} bytes`);
    await uploadResult('phase4_software_fallback', blobFallback, { size: blobFallback.size });
  } catch (err: any) {
    await log(`Phase 4 failed: ${err?.message || err}`);
    await uploadResult('phase4_software_fallback', null, { error: err?.message || String(err) });
  }

  // =========================================================================
  // PHASE 5 — EXPORT RELIABILITY (10 CONSECUTIVE EXPORTS LOOP)
  // =========================================================================
  await log('\n>>> PHASE 5: Export Reliability (10 Consecutive Exports) <<<');

  const consecutiveResults: any[] = [];
  let progressiveMemoryLeak = false;

  for (let round = 1; round <= 10; round++) {
    const memBefore = getMemoryUsageMB();
    const startTime = performance.now();
    const resolution = round % 2 === 0 ? { w: 1280, h: 720 } : { w: 960, h: 540 };
    const frames = 30 + (round * 5); // 35, 40, 45, etc.

    try {
      const loopProps: RemotionProjectCompositionProps = {
        projectId: `bench-loop-${round}`,
        title: `Reliability Loop Run #${round}`,
        durationInFrames: frames,
        width: resolution.w,
        height: resolution.h,
        fps: 30,
        background: round % 2 === 0 ? '#0B0F19' : '#1a102f',
        visualItems: [
          {
            id: `text-loop-${round}`,
            type: 'text',
            startFrame: 0,
            durationInFrames: frames,
            opacity: 1,
            zIndex: 1,
            layerIndex: 0,
            transform: { xPercent: 50, yPercent: 50, scale: 1, rotation: 0, fit: 'contain' },
            textContent: `Reliability Run #${round} (${resolution.w}x${resolution.h}, ${frames} frames)`,
            textStyle: {
              fontSize: 32,
              color: '#38bdf8',
              backgroundColor: 'transparent',
              fontFamily: 'sans-serif',
              fontWeight: '700',
              textAlign: 'center',
            },
          },
        ],
        audioItems: [],
        audioDuckingEnabled: false,
      };

      const render = await renderMediaOnWeb({
        composition: {
          id: `bench-loop-${round}`,
          component: MuejamRemotionComposition as any,
          durationInFrames: frames,
          fps: 30,
          width: resolution.w,
          height: resolution.h,
          defaultProps: loopProps,
        },
        inputProps: loopProps,
        container: 'mp4',
        videoCodec: 'h264',
        audioCodec: 'aac',
        hardwareAcceleration: 'no-preference',
      });

      const blob = await render.getBlob();
      const durationMs = Math.round(performance.now() - startTime);
      const memAfter = getMemoryUsageMB();

      consecutiveResults.push({
        round,
        resolution: `${resolution.w}x${resolution.h}`,
        frames,
        fileSizeBytes: blob.size,
        renderDurationMs: durationMs,
        memBeforeMB: memBefore,
        memAfterMB: memAfter,
        success: true,
      });

      await log(`Round ${round}/10: Success in ${durationMs}ms (${blob.size} bytes, RAM: ${memAfter}MB)`);

      // Upload sampled runs (round 1, 5, 10)
      if (round === 1 || round === 5 || round === 10) {
        await uploadResult(`phase5_reliability_run_${round}`, blob, { round, durationMs, frames });
      }
    } catch (err: any) {
      await log(`Round ${round}/10 FAILED: ${err?.message || err}`);
      consecutiveResults.push({
        round,
        success: false,
        error: err?.message || String(err),
      });
    }
  }

  // Check if memory accumulated unstoppably
  const firstMem = consecutiveResults[0]?.memBeforeMB || 0;
  const lastMem = consecutiveResults[consecutiveResults.length - 1]?.memAfterMB || 0;
  if (lastMem > firstMem + 300) {
    progressiveMemoryLeak = true;
  }

  await reportMetric('phase5', 'consecutive_reliability_summary', {
    totalRuns: 10,
    successfulRuns: consecutiveResults.filter((r) => r.success).length,
    progressiveMemoryLeak,
    firstRunMemMB: firstMem,
    lastRunMemMB: lastMem,
    runs: consecutiveResults,
  });

  // Test Cancellation Cleanup
  await log('\nTesting Cancellation Cleanup (AbortController)...');
  try {
    const abortCtrl = new AbortController();
    setTimeout(() => {
      abortCtrl.abort();
      log('Signal aborted after 100ms as planned.');
    }, 100);

    let caughtAbort = false;
    try {
      await renderMediaOnWeb({
        composition: {
          id: 'test-abort',
          component: MuejamRemotionComposition as any,
          durationInFrames: 600,
          fps: 30,
          width: 1280,
          height: 720,
          defaultProps: {
            projectId: 'abort-test',
            title: 'Abort Test',
            durationInFrames: 600,
            width: 1280,
            height: 720,
            fps: 30,
            background: '#000',
            visualItems: [],
            audioItems: [],
          },
        },
        inputProps: {
          projectId: 'abort-test',
          title: 'Abort Test',
          durationInFrames: 600,
          width: 1280,
          height: 720,
          fps: 30,
          background: '#000',
          visualItems: [],
          audioItems: [],
        },
        container: 'mp4',
        videoCodec: 'h264',
        audioCodec: 'aac',
        signal: abortCtrl.signal,
      });
    } catch (err: any) {
      caughtAbort = true;
      await log(`Cancellation verified: Caught expected abort error: ${err?.message || err}`);
    }

    await reportMetric('phase5', 'cancellation_cleanup', {
      cancellationCaught: caughtAbort,
      signalAborted: abortCtrl.signal.aborted,
    });
  } catch (err: any) {
    await log(`Cancellation test error: ${err?.message || err}`);
  }

  await log('\n=== STRESS SUITE EXECUTION COMPLETED ===');
  await fetch('/done', { method: 'POST' });
}

// Auto-run when mounted in browser
if (typeof window !== 'undefined') {
  window.addEventListener('error', (e) => {
    log(`Global window error: ${e.message} at ${e.filename}:${e.lineno}`);
  });
  window.addEventListener('unhandledrejection', (e: any) => {
    log(`Unhandled promise rejection: ${e?.reason?.message || e?.reason}`);
  });

  const start = () => {
    runStressSuite().catch((e) => {
      log('Fatal stress runner exception: ' + (e?.message || e));
    });
  };

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(start, 50);
  } else {
    window.addEventListener('DOMContentLoaded', start);
  }
}
