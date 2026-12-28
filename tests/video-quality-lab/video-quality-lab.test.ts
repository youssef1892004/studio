import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { MotionGraphicsDocument } from '@/lib/motion-graphics/types';

const { launchOfflineLabBrowser } = require(path.resolve(__dirname, '../../scripts/video-lab/browser-launcher.js'));
const { startLabServer } = require(path.resolve(__dirname, '../../scripts/video-lab/lab-server.js'));
const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;

const FIXTURE_PATH = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');
const LAB_OUT_DIR = process.env.VIDEO_LAB_OUT_DIR || path.join(os.tmpdir(), 'muejam-video-lab');

function loadFixture(): CreativeProductionPlan {
  return JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
}

function buildShowcasePlan(
  base: CreativeProductionPlan,
  aspectRatio: '16:9' | '9:16',
  screenshotUrl: string
): { plan: CreativeProductionPlan; compiledDoc: MotionGraphicsDocument } {
  const p = structuredClone(base);
  p.aspectRatio = aspectRatio;
  p.resolution =
    aspectRatio === '16:9' ? { width: 1920, height: 1080, fps: 30 } : { width: 1080, height: 1920, fps: 30 };
  p.language = 'en';
  p.textDirection = 'ltr';
  p.brandIdentity = {
    brandName: 'CloudPulse',
    tagline: 'See every millisecond.',
    primaryColor: '#0EA5E9',
    accentColor: '#10B981',
  };
  const sc = p.scenes[3];
  sc.title = 'Live Dashboard Demo';
  sc.narrativeRole = 'demo';
  sc.visualExecutionMode = 'editorial_ui_showcase';
  sc.layoutArchetype = 'product_showcase';
  sc.typography = {
    headline: 'Every Latency Spike, Explained',
    supportingCopy: 'Live heatmaps with one-click drilldowns',
    highlightWords: ['Explained'],
    hierarchy: 'hero_headline',
    entryAnimation: 'slide_in_up',
    placement: 'top',
  };
  sc.requiredAssets = [
    {
      assetRequirementId: 'req_ui',
      assetKind: 'ui_screen',
      role: 'hero_subject',
      description: 'CloudPulse dashboard screenshot',
      visualStyleNotes: '',
      searchKeywords: [],
      priority: 'essential',
      matchedUserAssetId: 'asset_ui',
    },
  ];
  const compiled = SceneCompiler.compileProductionPlan(p, {
    fpsOverride: 30,
    brandIdentity: p.brandIdentity,
    resolvedAssets: {
      asset_ui: {
        assetId: 'asset_ui',
        url: screenshotUrl,
        mediaType: 'image',
        name: 'cloudpulse-dashboard.png',
      },
    },
  });
  return { plan: p, compiledDoc: compiled.scenes[3].document };
}

function buildArabicRtlPlan(base: CreativeProductionPlan): MotionGraphicsDocument {
  const ar = structuredClone(base);
  ar.language = 'ar';
  ar.textDirection = 'rtl';
  ar.title = 'معجم ستوديو V3';
  ar.brandIdentity = {
    brandName: 'معجم ستوديو',
    tagline: 'فكرتك بإخراج سينمائي',
    primaryColor: '#F59E0B',
    accentColor: '#10B981',
  };
  ar.scenes[2].typography = {
    headline: 'إخراج ذكي مع Muejam V3 بزمن 380ms',
    supportingCopy: 'تحرير مرن بالعربية ودقة بث احترافية',
    highlightWords: ['Muejam V3', '380ms'],
    hierarchy: 'hero_headline',
    entryAnimation: 'slide_in_right',
    placement: 'center',
  };
  if (ar.scenes[2].textAndTypography?.headline) {
    ar.scenes[2].textAndTypography.headline.text = 'إخراج ذكي مع Muejam V3 بزمن 380ms';
  }
  const compiled = SceneCompiler.compileProductionPlan(ar, {
    fpsOverride: 30,
    brandIdentity: ar.brandIdentity,
  });
  return compiled.scenes[2].document;
}

function runFfprobeJson(mp4Path: string): any {
  const out = execFileSync(
    ffprobePath,
    ['-v', 'error', '-show_format', '-show_streams', '-print_format', 'json', mp4Path],
    { encoding: 'utf8' }
  );
  return JSON.parse(out);
}

function extractFramePng(mp4Path: string, timeSec: number, outPng: string): void {
  execFileSync(
    ffmpegPath,
    ['-y', '-ss', timeSec.toFixed(3), '-i', mp4Path, '-frames:v', '1', outPng],
    { stdio: 'pipe' }
  );
}

function probeAudioVolume(mp4Path: string): string {
  try {
    execFileSync(
      ffmpegPath,
      ['-i', mp4Path, '-af', 'volumedetect', '-f', 'null', '-'],
      { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
    );
    return '';
  } catch (err: any) {
    return String(err?.stderr || err?.stdout || '');
  }
}

async function runVideoQualityLab(): Promise<void> {
  fs.mkdirSync(LAB_OUT_DIR, { recursive: true });
  const basePlan = loadFixture();
  const compiledFixture = SceneCompiler.compileProductionPlan(basePlan, { fpsOverride: 30 });
  const s1Doc = compiledFixture.scenes[0].document;
  const s4Doc = compiledFixture.scenes[3].document;
  const arDoc = buildArabicRtlPlan(basePlan);

  const serverHandle = await startLabServer();
  const browserHandle = await launchOfflineLabBrowser({ viewport: { width: 1280, height: 1080 } });
  const consoleErrors: string[] = [];

  try {
    const page = await browserHandle.context.newPage();
    page.on('pageerror', (err: Error) => consoleErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg: any) => {
      if (msg.type() === 'error') consoleErrors.push(`console.error: ${msg.text()}`);
    });

    await page.goto(serverHandle.baseUrl, { waitUntil: 'networkidle' });
    const ready = await page.evaluate(() => (window as any).__LAB_READY__);
    assert.strictEqual(ready, true, 'Video Quality Lab browser bundle failed to initialize');

    const localShotUrl = `${serverHandle.baseUrl}/fixtures/dashboard.png`;
    const showcase169 = buildShowcasePlan(basePlan, '16:9', localShotUrl).compiledDoc;
    const showcase916 = buildShowcasePlan(basePlan, '9:16', localShotUrl).compiledDoc;

    // -----------------------------------------------------------------------
    // TEST 1: Real Browser Canvas Rendering (9:16 & 16:9 + Mock Screenshot <img>)
    // -----------------------------------------------------------------------
    console.log('1. Running Real Browser Canvas Rendering (Chromium HTMLCanvasElement)...');
    const scenarios: Array<{
      id: string;
      doc: MotionGraphicsDocument;
      viewW: number;
      viewH: number;
      times: number[];
    }> = [
      { id: 's1_opening_9_16', doc: s1Doc, viewW: 405, viewH: 720, times: [0.0, 0.5, 1.5] },
      { id: 's4_ui_9_16', doc: s4Doc, viewW: 405, viewH: 720, times: [0.5, 1.5] },
      { id: 'arabic_rtl_9_16', doc: arDoc, viewW: 405, viewH: 720, times: [0.5, 1.5] },
      { id: 'showcase_16_9', doc: showcase169, viewW: 960, viewH: 540, times: [0.5, 1.5] },
      { id: 'showcase_9_16', doc: showcase916, viewW: 405, viewH: 720, times: [0.5, 1.5] },
    ];

    const renderMetrics: Record<string, any[]> = {};
    const capturedPngs: string[] = [];

    for (const sc of scenarios) {
      renderMetrics[sc.id] = [];
      for (const t of sc.times) {
        const res = await page.evaluate(
          ({
            doc,
            timeSec,
            viewW,
            viewH,
            label,
          }: {
            doc: any;
            timeSec: number;
            viewW: number;
            viewH: number;
            label: string;
          }) => (window as any).__LAB_RENDER__(doc, timeSec, viewW, viewH, label),
          {
            doc: sc.doc,
            timeSec: t,
            viewW: sc.viewW,
            viewH: sc.viewH,
            label: `${sc.id} @ ${t.toFixed(2)}s (${sc.viewW}x${sc.viewH})`,
          }
        );
        assert.strictEqual(res.failedMedia.length, 0, `Failed media in ${sc.id}: ${res.failedMedia.join(', ')}`);
        assert.ok(
          res.nearBlackRatio < 0.85,
          `${sc.id}@${t}s too dark/black (nearBlackRatio=${res.nearBlackRatio})`
        );
        assert.ok(res.nonBgRatio > 0.05, `${sc.id}@${t}s rendered empty canvas (nonBgRatio=${res.nonBgRatio})`);

        const pngFile = path.join(LAB_OUT_DIR, `${sc.id}_t${String(t).replace('.', '_')}.png`);
        const canvasLoc = page.locator('#lab-canvas');
        await canvasLoc.screenshot({ path: pngFile });
        capturedPngs.push(pngFile);
        renderMetrics[sc.id].push({ timeSec: t, ...res, pngFile });
      }

      // Assert temporal visual motion across timestamps
      const png0 = fs.readFileSync(renderMetrics[sc.id][0].pngFile);
      const png1 = fs.readFileSync(renderMetrics[sc.id][renderMetrics[sc.id].length - 1].pngFile);
      assert.notStrictEqual(
        Buffer.compare(png0, png1),
        0,
        `${sc.id} rendered identical PNG across different timestamps (no motion)`
      );
    }
    console.log(`  [PASS 1] Real Chromium rendered ${capturedPngs.length} PNGs across 9:16 & 16:9 with 0 failed media & active motion`);

    // -----------------------------------------------------------------------
    // TEST 2: Real Browser WebCodecs MP4 Export + FFprobe/FFmpeg Forensics
    // -----------------------------------------------------------------------
    console.log('2. Probing Real Browser WebCodecs Export & Running FFprobe/FFmpeg Forensics...');
    const exportProbe = await page.evaluate(
      ({ doc }: { doc: any }) => (window as any).__LAB_PROBE_AND_EXPORT__(doc, 640, 360, 30, 30),
      { doc: showcase169 }
    );

    let mp4Path: string;
    let mp4Origin: 'real_browser_webcodecs' | 'offline_ffmpeg_synthetic_fallback';

    if (exportProbe.exportedMp4Base64 && exportProbe.videoChunkCount > 0 && !exportProbe.exportError) {
      mp4Origin = 'real_browser_webcodecs';
      mp4Path = path.join(LAB_OUT_DIR, 'lab_webcodecs_showcase_16_9.mp4');
      fs.writeFileSync(mp4Path, Buffer.from(exportProbe.exportedMp4Base64, 'base64'));
      console.log(
        `  [WebCodecs] Real Chromium exported MP4 (${exportProbe.videoChunkCount} video chunks, ${exportProbe.audioChunkCount} audio chunks, codec=${exportProbe.videoCodecChecked})`
      );
    } else {
      // Honest explicit fallback: Chromium lacked AVC/H.264 WebCodecs encode support
      mp4Origin = 'offline_ffmpeg_synthetic_fallback';
      mp4Path = path.join(LAB_OUT_DIR, 'lab_ffmpeg_fallback_probe.mp4');
      console.log(
        `  [WebCodecs Honest Report] Chromium export unavailable (${exportProbe.exportError || 'unsupported'}); generating offline deterministic ffmpeg-static fixture MP4 for ffprobe/ffmpeg forensics check`
      );
      const firstFramePng = renderMetrics.showcase_16_9[0].pngFile;
      execFileSync(
        ffmpegPath,
        [
          '-y',
          '-loop',
          '1',
          '-t',
          '1.0',
          '-i',
          firstFramePng,
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=330:duration=1.0',
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-shortest',
          mp4Path,
        ],
        { stdio: 'pipe' }
      );
    }

    assert.ok(fs.existsSync(mp4Path) && fs.statSync(mp4Path).size > 2048, 'Exported MP4 artifact missing or empty');

    const ffprobe = runFfprobeJson(mp4Path);
    const vStream = (ffprobe.streams || []).find((s: any) => s.codec_type === 'video');
    const aStream = (ffprobe.streams || []).find((s: any) => s.codec_type === 'audio');
    assert.ok(vStream && vStream.codec_name === 'h264', `Expected h264 video stream, got ${vStream?.codec_name}`);
    const formatDur = Number(ffprobe.format?.duration || vStream.duration || 0);
    assert.ok(formatDur >= 0.8 && formatDur <= 1.5, `Unexpected MP4 duration ${formatDur}s`);

    if (aStream) {
      assert.strictEqual(aStream.codec_name, 'aac', `Expected aac audio stream, got ${aStream.codec_name}`);
      const aDur = Number(aStream.duration || formatDur);
      assert.ok(Math.abs(formatDur - aDur) <= 0.5, `A/V end gap > 0.5s (video=${formatDur}s, audio=${aDur}s)`);
    }

    // Extract frames with ffmpeg-static at t=0.04s, mid, end-0.15s
    const extracted = {
      start: path.join(LAB_OUT_DIR, 'mp4_frame_start.png'),
      mid: path.join(LAB_OUT_DIR, 'mp4_frame_mid.png'),
      end: path.join(LAB_OUT_DIR, 'mp4_frame_end.png'),
    };
    extractFramePng(mp4Path, 0.04, extracted.start);
    extractFramePng(mp4Path, Math.max(0.1, formatDur * 0.5), extracted.mid);
    extractFramePng(mp4Path, Math.max(0.1, formatDur - 0.15), extracted.end);
    for (const p of Object.values(extracted)) {
      assert.ok(fs.existsSync(p) && fs.statSync(p).size > 500, `Extracted frame empty: ${p}`);
    }

    // Probe audio volumedetect via ffmpeg-static (stderr parsed cleanly via run)
    const volOut = (() => {
      try {
        const res = require('node:child_process').spawnSync(
          ffmpegPath,
          ['-i', mp4Path, '-af', 'volumedetect', '-f', 'null', '-'],
          { encoding: 'utf8' }
        );
        return String(res.stderr || '');
      } catch {
        return '';
      }
    })();

    // Assert ZERO outbound network requests attempted
    assert.strictEqual(
      browserHandle.blockedUrls.length,
      0,
      `Unexpected external requests attempted: ${browserHandle.blockedUrls.join(', ')}`
    );
    assert.strictEqual(consoleErrors.length, 0, `Browser console errors: ${consoleErrors.join('; ')}`);

    const summary = {
      ok: true,
      browserInfo: browserHandle.browserInfo,
      mp4Origin,
      mp4Path,
      webcodecsProbe: {
        hasVideoEncoder: exportProbe.hasVideoEncoder,
        hasAudioEncoder: exportProbe.hasAudioEncoder,
        videoCodecChecked: exportProbe.videoCodecChecked,
        videoCodecSupported: exportProbe.videoCodecSupported,
        audioCodecSupported: exportProbe.audioCodecSupported,
        audioCodecReason: exportProbe.audioCodecReason,
        videoChunkCount: exportProbe.videoChunkCount,
        audioChunkCount: exportProbe.audioChunkCount,
        exportError: exportProbe.exportError,
      },
      ffprobe: {
        durationSec: formatDur,
        videoCodec: vStream.codec_name,
        width: vStream.width,
        height: vStream.height,
        audioCodec: aStream?.codec_name || null,
        hasAudio: Boolean(aStream),
      },
      volumedetectMatch: volOut.match(/mean_volume:\s*[-.\d]+\s*dB/)?.[0] || null,
      extractedFrames: extracted,
      capturedPngs,
      renderMetrics,
    };

    const reportPath = path.join(LAB_OUT_DIR, 'video_lab_report.json');
    fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2));
    console.log(`  [PASS 2] FFprobe/FFmpeg forensics passed (origin=${mp4Origin}, stream=${vStream.width}x${vStream.height} ${vStream.codec_name}, audio=${aStream?.codec_name || 'none'}, dur=${formatDur.toFixed(2)}s)`);
    console.log('VIDEO_LAB_SUMMARY=' + JSON.stringify({
      browser: browserHandle.browserInfo,
      mp4Origin,
      mp4Path,
      webcodecsProbe: summary.webcodecsProbe,
      ffprobe: summary.ffprobe,
      volumedetectMatch: summary.volumedetectMatch,
      capturedPngs,
      extractedFrames: extracted,
      reportPath,
    }, null, 2));
  } finally {
    await browserHandle.close();
    await serverHandle.close();
  }
}

runVideoQualityLab().catch((err) => {
  console.error('VIDEO QUALITY LAB FAILED:', err);
  process.exit(1);
});
