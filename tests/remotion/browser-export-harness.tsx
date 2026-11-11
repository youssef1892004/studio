/**
 * Headless Browser Export Test Harness
 * Executed inside Microsoft Edge to run actual @remotion/web-renderer exports.
 */

import React from 'react';
import { canRenderMediaOnWeb, renderMediaOnWeb } from '@remotion/web-renderer';
import { MuejamRemotionComposition } from '../../src/remotion/compositions/MuejamRemotionComposition';
import { RemotionProjectCompositionProps } from '../../src/remotion/types/project-render.types';

// Simple tone generator for audio track testing in Web Audio / WebCodecs
function createSilentAudioDataUri(durationSec: number): string {
  // 1-second 44.1kHz mono silent WAV
  return 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAP//';
}

async function logToServer(msg: string) {
  console.log('[BrowserHarness]', msg);
  try {
    await fetch('/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: msg }),
    });
  } catch (e) {}
}

async function postResult(testName: string, blob: Blob | null, meta: any) {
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
      body: JSON.stringify({ error: meta.error || 'No blob generated' }),
    });
  }
}

async function runBrowserExports() {
  await logToServer('Starting Browser Export Suite inside Edge...');

  // 1. Verify Browser WebCodecs Capabilities
  const canRender = await canRenderMediaOnWeb({
    width: 1920,
    height: 1080,
    container: 'mp4',
    videoCodec: 'h264',
    audioCodec: 'aac',
  });
  await logToServer(`canRenderMediaOnWeb result: canRender=${canRender.canRender}, videoCodec=${canRender.resolvedVideoCodec}`);

  if (!canRender.canRender) {
    await postResult('capabilities_failed', null, { issues: canRender.issues });
    return;
  }

  // TEST 1: 1920x1080 @ 30 FPS (1.5 seconds / 45 frames for fast execution in CI)
  // Contains Arabic text with RTL styling, multi-element visual tracks, and audio
  await logToServer('Executing Test 1: 1920x1080 @ 30 FPS (45 frames)...');
  try {
    const test1Props: RemotionProjectCompositionProps = {
      projectId: 'p-1080p',
      title: '1080p Export Test',
      durationInFrames: 45,
      width: 1920,
      height: 1080,
      fps: 30,
      background: '#070D18',
      visualItems: [
        {
          id: 'text-arabic-title',
          type: 'text',
          startFrame: 0,
          durationInFrames: 45,
          opacity: 1,
          zIndex: 1,
          layerIndex: 0,
          transform: {
            xPercent: 50,
            yPercent: 40,
            scale: 1,
            rotation: 0,
            fit: 'contain',
          },
          textContent: 'معجم ستوديو: رندرة متصفح متقدمة فائقة الدقة',
          textStyle: {
            fontSize: 48,
            color: '#38bdf8',
            backgroundColor: 'transparent',
            fontFamily: 'sans-serif',
            fontWeight: '700',
            textAlign: 'center',
            lineHeight: 1.4,
          },
        },
        {
          id: 'text-subtitle',
          type: 'text',
          startFrame: 10,
          durationInFrames: 35,
          opacity: 0.9,
          zIndex: 2,
          layerIndex: 1,
          transform: {
            xPercent: 50,
            yPercent: 60,
            scale: 1,
            rotation: 0,
            fit: 'contain',
          },
          textContent: 'Next.js 15 + Remotion WebCodecs H.264 / AAC MP4',
          textStyle: {
            fontSize: 28,
            color: '#94a3b8',
            backgroundColor: 'transparent',
            fontFamily: 'sans-serif',
            fontWeight: '400',
            textAlign: 'center',
            lineHeight: 1.2,
          },
        },
      ],
      audioItems: [
        {
          id: 'audio-voice',
          type: 'voice',
          startFrame: 0,
          durationInFrames: 45,
          startFromFrame: 0,
          playbackRate: 1.0,
          baseVolume: 1.0,
          fadeInFrames: 5,
          fadeOutFrames: 5,
          isMuted: false,
          src: createSilentAudioDataUri(1.5),
        },
      ],
      audioDuckingEnabled: true,
    };

    const startTime1 = performance.now();
    const render1 = await renderMediaOnWeb({
      composition: {
        id: 'test-1080p',
        component: MuejamRemotionComposition as any,
        durationInFrames: 45,
        fps: 30,
        width: 1920,
        height: 1080,
        defaultProps: test1Props,
      },
      inputProps: test1Props,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      preferredEffectBackend: 'auto',
      hardwareAcceleration: 'no-preference',
    });

    const blob1 = await render1.getBlob();
    const durationMs1 = Math.round(performance.now() - startTime1);
    await logToServer(`Test 1 finished: ${blob1.size} bytes in ${durationMs1}ms`);
    await postResult('test_1080p_30fps', blob1, {
      width: 1920,
      height: 1080,
      fps: 30,
      totalFrames: 45,
      fileSizeBytes: blob1.size,
      renderDurationMs: durationMs1,
    });
  } catch (err: any) {
    await logToServer(`Test 1 error: ${err?.message || err}`);
    await postResult('test_1080p_30fps', null, { error: err?.message || String(err) });
  }

  // TEST 2: 1280x720 @ 30 FPS (30 frames / 1.0 second)
  await logToServer('Executing Test 2: 1280x720 @ 30 FPS (30 frames)...');
  try {
    const test2Props: RemotionProjectCompositionProps = {
      projectId: 'p-720p',
      title: '720p Export Test',
      durationInFrames: 30,
      width: 1280,
      height: 720,
      fps: 30,
      background: '#0B132B',
      visualItems: [
        {
          id: 'text-720p',
          type: 'text',
          startFrame: 0,
          durationInFrames: 30,
          opacity: 1,
          zIndex: 1,
          layerIndex: 0,
          transform: {
            xPercent: 50,
            yPercent: 50,
            scale: 1,
            rotation: 0,
            fit: 'contain',
          },
          textContent: '1280x720 @ 30 FPS Verified',
          textStyle: {
            fontSize: 40,
            color: '#10b981',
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

    const startTime2 = performance.now();
    const render2 = await renderMediaOnWeb({
      composition: {
        id: 'test-720p',
        component: MuejamRemotionComposition as any,
        durationInFrames: 30,
        fps: 30,
        width: 1280,
        height: 720,
        defaultProps: test2Props,
      },
      inputProps: test2Props,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
    });

    const blob2 = await render2.getBlob();
    const durationMs2 = Math.round(performance.now() - startTime2);
    await logToServer(`Test 2 finished: ${blob2.size} bytes in ${durationMs2}ms`);
    await postResult('test_720p_30fps', blob2, {
      width: 1280,
      height: 720,
      fps: 30,
      totalFrames: 30,
      fileSizeBytes: blob2.size,
      renderDurationMs: durationMs2,
    });
  } catch (err: any) {
    await logToServer(`Test 2 error: ${err?.message || err}`);
    await postResult('test_720p_30fps', null, { error: err?.message || String(err) });
  }

  // TEST 3: Shortened Duration (15 frames / 0.5s)
  await logToServer('Executing Test 3: Shortened Duration (15 frames)...');
  try {
    const test3Props: RemotionProjectCompositionProps = {
      projectId: 'p-short',
      title: 'Short Export Test',
      durationInFrames: 15,
      width: 1280,
      height: 720,
      fps: 30,
      background: '#1a102f',
      visualItems: [
        {
          id: 'text-short',
          type: 'text',
          startFrame: 0,
          durationInFrames: 15,
          opacity: 1,
          zIndex: 1,
          layerIndex: 0,
          transform: {
            xPercent: 50,
            yPercent: 50,
            scale: 1,
            rotation: 0,
            fit: 'contain',
          },
          textContent: 'Short Scene 0.5s',
          textStyle: {
            fontSize: 36,
            color: '#f43f5e',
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

    const startTime3 = performance.now();
    const render3 = await renderMediaOnWeb({
      composition: {
        id: 'test-short',
        component: MuejamRemotionComposition as any,
        durationInFrames: 15,
        fps: 30,
        width: 1280,
        height: 720,
        defaultProps: test3Props,
      },
      inputProps: test3Props,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
    });

    const blob3 = await render3.getBlob();
    const durationMs3 = Math.round(performance.now() - startTime3);
    await logToServer(`Test 3 finished: ${blob3.size} bytes in ${durationMs3}ms`);
    await postResult('test_shortened_15frames', blob3, {
      width: 1280,
      height: 720,
      fps: 30,
      totalFrames: 15,
      fileSizeBytes: blob3.size,
      renderDurationMs: durationMs3,
    });
  } catch (err: any) {
    await logToServer(`Test 3 error: ${err?.message || err}`);
    await postResult('test_shortened_15frames', null, { error: err?.message || String(err) });
  }

  await logToServer('ALL TESTS COMPLETED');
  await fetch('/done', { method: 'POST' });
}

// Auto-run when loaded in browser
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    runBrowserExports().catch((e) => {
      logToServer('Fatal suite exception: ' + (e?.message || e));
    });
  });
}
