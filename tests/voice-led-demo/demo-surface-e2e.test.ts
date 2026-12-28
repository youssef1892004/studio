import assert from 'node:assert';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  auditCroppedElementLegibility,
  computeMinimumReadableTextPx,
  snapFocusRegionWithPadding,
} from '@/lib/composition/media-crop';
import {
  buildVoiceLedDemoProduction,
  dedupeVoiceLedShots,
} from '@/lib/voice-led-demo/compiler';
import { buildWordTimedTranscriptSegments } from '@/lib/voice-led-demo/transcript-timing';
import { isVoiceLedDemoSurfaceEnabled } from '@/lib/voice-led-demo/feature-flag';
import { evaluateStockCandidateSafety, toDemoStockCandidateRef } from '@/lib/voice-led-demo/stock-safety';
import type { StructuralShotFingerprint } from '@/lib/voice-led-demo/region-detector';

const { launchOfflineLabBrowser } = require(
  path.resolve(__dirname, '../../scripts/video-lab/browser-launcher.js')
);
const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;

const OUT_DIR =
  process.env.DEMO_SURFACE_E2E_OUT_DIR || path.join(os.tmpdir(), 'muejam-demo-surface-e2e');
const DEMO_PORT = Number(process.env.DEMO_SURFACE_E2E_PORT || 3113);
const BASE_URL = `http://127.0.0.1:${DEMO_PORT}`;

function runFfprobeJson(filePath: string): any {
  const stdout = execFileSync(
    ffprobePath,
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath],
    { encoding: 'utf8' }
  );
  return JSON.parse(stdout);
}

function extractFramePng(mp4Path: string, timestampSec: number, outPngPath: string): void {
  execFileSync(
    ffmpegPath,
    ['-y', '-ss', timestampSec.toFixed(3), '-i', mp4Path, '-frames:v', '1', outPngPath],
    { stdio: 'pipe' }
  );
}

async function waitForNextReady(url: string, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error(`Timed out waiting for Next.js dev server at ${url}`);
}

async function stopChildProcess(proc: ChildProcess): Promise<void> {
  if (!proc.pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGKILL');
    }
  } catch {}
}

async function exportBlobFromDownloadLink(page: any, linkSelector: string, outPath: string): Promise<void> {
  const bytes: number[] = await page.evaluate(async (sel: string) => {
    const a = document.querySelector(sel) as HTMLAnchorElement | null;
    if (!a || !a.href) throw new Error(`Missing download link ${sel}`);
    const res = await fetch(a.href);
    const buf = await res.arrayBuffer();
    return Array.from(new Uint8Array(buf));
  }, linkSelector);
  fs.writeFileSync(outPath, Buffer.from(bytes));
}

async function setReactNumberInput(page: any, testId: string, value: number): Promise<void> {
  await page.evaluate(
    ({ tid, val }: { tid: string; val: number }) => {
      const el = document.querySelector(`[data-testid="${tid}"]`) as HTMLInputElement | null;
      if (!el) throw new Error(`Missing input [data-testid="${tid}"]`);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(el, String(val));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { tid: testId, val: value }
  );
}

async function runDemoSurfaceE2E() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('=== Running Isolated /demo Voice-Led Surface E2E Acceptance Suite ===');

  // -------------------------------------------------------------------------
  // TEST 1: Strict Isolation, Feature Flag, Snap/Padding & Pre-Export Clipping Check
  // -------------------------------------------------------------------------
  const classicSrc = fs.readFileSync(
    path.resolve(__dirname, '../../src/components/studio/panels/AIDirectorPanel.tsx'),
    'utf8'
  );
  const brainViewSrc = fs.readFileSync(
    path.resolve(__dirname, '../../src/components/studio/panels/AICreativeBrainView.tsx'),
    'utf8'
  );
  const workspaceSrc = fs.readFileSync(
    path.resolve(__dirname, '../../src/components/creation-chat/CreationChatWorkspace.tsx'),
    'utf8'
  );
  assert.ok(!/voice-led-demo|\/demo\b/.test(classicSrc), 'Classic Director must stay isolated from /demo');
  assert.ok(!/voice-led-demo|\/demo\b/.test(brainViewSrc), 'AICreativeBrainView must stay isolated from /demo');
  assert.ok(!/voice-led-demo|\/demo\b/.test(workspaceSrc), 'CreationChatWorkspace must stay isolated from /demo');

  const prevFlag = process.env.NEXT_PUBLIC_ENABLE_VOICE_LED_DEMO;
  process.env.NEXT_PUBLIC_ENABLE_VOICE_LED_DEMO = 'false';
  assert.strictEqual(isVoiceLedDemoSurfaceEnabled(), false, 'Feature flag must disable /demo cleanly');
  if (prevFlag === undefined) delete process.env.NEXT_PUBLIC_ENABLE_VOICE_LED_DEMO;
  else process.env.NEXT_PUBLIC_ENABLE_VOICE_LED_DEMO = prevFlag;
  assert.strictEqual(isVoiceLedDemoSurfaceEnabled(), true, 'Feature flag default enabled');

  // Verify unpadded tight crop + pan_lr flags CLIPPED_DETECTED_TEXT, and snapFocusRegionWithPadding fixes it
  const tightClipAudit = auditCroppedElementLegibility({
    crop: { x: 24, y: 6, width: 48, height: 42 },
    detectedRegions: [
      { label: 'GLOBAL UPTIME CLUSTER / 99.98%', x: 27, y: 10, width: 42, height: 32 },
    ],
    srcW: 1920,
    srcH: 1080,
    canvasW: 1080,
    canvasH: 1920,
    fit: 'contain',
    panZoom: { startScale: 1.08, endScale: 1.08, startX: -3.2, endX: 3.2 },
  });
  assert.strictEqual(tightClipAudit.passed, false, 'Pre-export audit must detect left/right text clipping under pan_lr/zoom');
  assert.strictEqual(tightClipAudit.issues[0]?.code, 'CLIPPED_DETECTED_TEXT');

  const snappedBox = snapFocusRegionWithPadding({
    focusRegion: { x: 24, y: 6, width: 48, height: 42 },
    detectedRegions: [
      { label: 'GLOBAL UPTIME CLUSTER / 99.98%', x: 27, y: 10, width: 42, height: 32 },
    ],
    paddingPercentX: 4,
    paddingPercentY: 4,
    maxScaleOverscan: 1.04,
  });
  const paddedAudit = auditCroppedElementLegibility({
    crop: snappedBox,
    detectedRegions: [
      { label: 'GLOBAL UPTIME CLUSTER / 99.98%', x: 27, y: 10, width: 42, height: 32 },
    ],
    srcW: 1920,
    srcH: 1080,
    canvasW: 1080,
    canvasH: 1920,
    fit: 'contain',
    panZoom: { startScale: 1.0, endScale: 1.04 },
  });
  assert.strictEqual(paddedAudit.passed, true, 'Snapped + padded focus region must pass pre-export clipping audit');

  // Verify MISSING_CAPTIONS blocker when neither script nor transcript is supplied
  const noCaptionsBuild = buildVoiceLedDemoProduction({
    audioUrl: 'blob:http://localhost/test.mp3',
    audioDurationSec: 4.5,
    scriptText: '',
    aspectRatio: '9:16',
    shots: [
      {
        id: 's_nocap',
        name: 'Hero',
        imageUrl: 'blob:http://localhost/h.png',
        naturalWidth: 1440,
        naturalHeight: 900,
      },
    ],
  });
  assert.strictEqual(noCaptionsBuild.preExportAudit.passed, false, 'Missing captions must block export');
  assert.ok(
    noCaptionsBuild.preExportAudit.errors.some((e) => e.issue.code === 'MISSING_CAPTIONS'),
    'Must report MISSING_CAPTIONS error code'
  );

  // Verify THIN_WIDE_STRIP rejection if wide shot is forced into full_frame_hold on 9:16
  const thinStripBuild = buildVoiceLedDemoProduction({
    audioUrl: 'blob:http://localhost/test.mp3',
    audioDurationSec: 3.0,
    scriptText: 'Clean product overview.',
    aspectRatio: '9:16',
    shots: [
      {
        id: 's_thin',
        name: 'Wide Desktop',
        imageUrl: 'blob:http://localhost/w.png',
        naturalWidth: 1920,
        naturalHeight: 1080,
        focusRegion: { x: 0, y: 0, width: 100, height: 100 },
        hasExplicitFocusCrop: true,
        presentationMode: 'full_frame_hold',
      },
    ],
  });
  assert.strictEqual(thinStripBuild.preExportAudit.passed, false, 'Contained wide thin strip must block export');
  assert.ok(
    thinStripBuild.preExportAudit.errors.some((e) => e.issue.code === 'THIN_WIDE_STRIP'),
    'Must report THIN_WIDE_STRIP when wide screenshot is unframed'
  );

  // Verify auto wide shot selects browser_frame_pan (>=85% width) & enforces >=77px readability floor
  assert.strictEqual(computeMinimumReadableTextPx(1920), 77);
  const tinyUiFloorBuild = buildVoiceLedDemoProduction({
    audioUrl: 'blob:http://localhost/test.mp3',
    audioDurationSec: 3.0,
    scriptText: 'Zoom into metrics cleanly.',
    aspectRatio: '9:16',
    shots: [
      {
        id: 's_tiny',
        name: 'Tiny UI',
        imageUrl: 'blob:http://localhost/t.png',
        naturalWidth: 1920,
        naturalHeight: 1080,
        enforceUiTextFloor: true,
        detectedTextBands: [
          { x: 15, y: 20, width: 55, height: 4, srcPixelHeight: 18, srcPixelWidth: 1056 },
        ],
      },
    ],
  });
  assert.strictEqual(tinyUiFloorBuild.preExportAudit.passed, false, 'Undersized primary UI text (<77px) must block export');
  assert.ok(
    tinyUiFloorBuild.preExportAudit.errors.some((e) => e.issue.code === 'PRIMARY_TEXT_TOO_SMALL'),
    'Must report PRIMARY_TEXT_TOO_SMALL error'
  );

  // Verify same-page localized screenshots deduplicate cleanly
  const fpA: StructuralShotFingerprint = {
    gridLum: Array(160).fill(0.15),
    bandProfile: Array(72).fill(0.2),
    aspectRatio: 1.6,
    backdropColor: '#0A1624',
  };
  const fpB: StructuralShotFingerprint = {
    gridLum: Array(160).fill(0.16),
    bandProfile: Array(72).fill(0.21),
    aspectRatio: 1.6,
    backdropColor: '#0A1624',
  };
  const deduped = dedupeVoiceLedShots([
    { id: 'en', name: 'home_en', imageUrl: 'blob:a', structuralFingerprint: fpA },
    { id: 'ar', name: 'home_ar', imageUrl: 'blob:b', structuralFingerprint: fpB },
  ]);
  assert.strictEqual(deduped.uniqueShots.length, 1);
  assert.strictEqual(deduped.droppedDuplicates[0]?.droppedShotId, 'ar');

  // Verify word-timed STT transcript subdivision preserves exact word timestamps
  const wordSegs = buildWordTimedTranscriptSegments(
    [
      {
        start: 0,
        end: 6.4,
        text: 'Open the workspace cleanly. Preview your frames. Export fast MP4.',
        words: [
          { word: 'Open', start: 0.05, end: 0.4 },
          { word: 'the', start: 0.42, end: 0.6 },
          { word: 'workspace', start: 0.62, end: 1.2 },
          { word: 'cleanly.', start: 1.22, end: 1.8 },
          { word: 'Preview', start: 2.15, end: 2.7 },
          { word: 'your', start: 2.72, end: 3.0 },
          { word: 'frames.', start: 3.02, end: 3.6 },
          { word: 'Export', start: 4.1, end: 4.7 },
          { word: 'fast', start: 4.72, end: 5.2 },
          { word: 'MP4.', start: 5.22, end: 6.3 },
        ],
      },
    ],
    6.4,
    3
  );
  assert.strictEqual(wordSegs.length, 3, 'Word-timed STT must subdivide merged transcript on spoken sentence/pause boundaries');
  assert.ok(wordSegs.every((s) => (s.words?.length || 0) >= 3));

  // Verify Rules 1-5 offline: stock safety gate, product priority, <6s chunked video loop, distinct blocks & SFX cues
  assert.strictEqual(
    evaluateStockCandidateSafety({
      provider: 'pixabay',
      title: 'Portrait model face closeup',
      tags: ['face', 'portrait', 'studio'],
      sourcePageUrl: 'https://pixabay.com/videos/id-1/',
      downloadUrl: 'https://cdn.pixabay.com/video/1.mp4',
    }).safe,
    false,
    'Stock safety gate must block identifiable faces'
  );
  assert.strictEqual(
    evaluateStockCandidateSafety({
      provider: 'pixabay',
      title: 'Competitor app Adobe Premiere',
      tags: ['software', 'logo', 'adobe'],
      sourcePageUrl: 'https://pixabay.com/videos/id-2/',
      downloadUrl: 'https://cdn.pixabay.com/video/2.mp4',
    }).safe,
    false,
    'Stock safety gate must block third-party competitor logos'
  );
  const safeVidCand = toDemoStockCandidateRef({
    id: 'pixabay_vid_999',
    mediaType: 'video',
    title: 'Abstract Digital Motion',
    tags: ['abstract', 'digital', 'motion'],
    previewUrl: 'https://cdn.pixabay.com/video/mock-999-small.mp4',
    thumbnailUrl: 'https://i.vimeocdn.com/video/999_640x360.jpg',
    downloadUrl: 'https://cdn.pixabay.com/video/mock-999-large.mp4',
    sourcePageUrl: 'https://pixabay.com/videos/id-999/',
    durationSec: 4.5,
    width: 1920,
    height: 1080,
    aspectRatio: 1.778,
    safetyApproved: true,
    safetyReason: 'Verified clean',
    safetyMethod: 'tag_policy_filter',
  });
  const stockDemoBuild = buildVoiceLedDemoProduction({
    audioUrl: 'blob:http://localhost/test30.mp3',
    audioDurationSec: 20.0,
    scriptText:
      'Open with a creative vision. Inspect your main hero studio headline. Edit timelines fast and smart. Preview crisp vertical frames. Export ready reels today.',
    aspectRatio: '9:16',
    allowStockFill: true,
    sfxLevel: 0.2,
    sfxMuted: false,
    stockPoolBySegment: {
      0: { video: safeVidCand },
      3: { video: safeVidCand },
      4: { video: safeVidCand },
    },
    shots: [
      {
        id: 'p1',
        name: 'Product Home',
        imageUrl: 'blob:http://localhost/p1.png',
        naturalWidth: 1440,
        naturalHeight: 900,
        detectedTextBands: [
          { x: 26, y: 37, width: 51, height: 7, srcPixelHeight: 65, srcPixelWidth: 733 },
          { x: 40, y: 57, width: 20, height: 4, srcPixelHeight: 36, srcPixelWidth: 288 },
        ],
      },
    ],
  });
  assert.strictEqual(
    stockDemoBuild.usedStockItems.length,
    2,
    'Stock must be capped at 2 shots (opener & end_card) for <=40s videos'
  );
  assert.ok(
    stockDemoBuild.shotMetrics.some((m) => m.sourceType === 'screenshot'),
    'Core demo sentences must keep readable product screenshot (Product always wins)'
  );
  assert.ok(
    stockDemoBuild.timelineItems
      .filter((it) => it.type === 'video')
      .every((it) => it.duration <= 5.85),
    'All stock video clips must stay strictly under 6 seconds per play chunk'
  );
  assert.ok(
    stockDemoBuild.sfxCues.some((c) => c.cueType === 'transition_whoosh' || c.cueType === 'transition_click') &&
      stockDemoBuild.sfxCues.some((c) => c.cueType === 'cta_accent'),
    'SFX must auto-place transitions + CTA accent'
  );
  const mutedBuild = buildVoiceLedDemoProduction({
    audioUrl: 'blob:http://localhost/test30.mp3',
    audioDurationSec: 8.0,
    scriptText: 'One. Two.',
    aspectRatio: '9:16',
    sfxMuted: true,
    shots: [
      {
        id: 'p1',
        name: 'Product Home',
        imageUrl: 'blob:http://localhost/p1.png',
        naturalWidth: 1440,
        naturalHeight: 900,
        detectedTextBands: [
          { x: 26, y: 37, width: 51, height: 7, srcPixelHeight: 65, srcPixelWidth: 733 },
        ],
      },
    ],
  });
  assert.strictEqual(mutedBuild.sfxCues.length, 0, 'sfxMuted toggle must suppress all SFX cues');

  console.log('  [PASS 1] Isolation, feature flag, captions block, wide strip guard, 4% floor, word-timed STT, stock safety/rules 1-5 & dedupe verified');

  // -------------------------------------------------------------------------
  // Launch real Next.js server & Chromium browser for Acceptance Runs 1 & 2
  // -------------------------------------------------------------------------
  const nextBin = path.resolve(__dirname, '../../node_modules/next/dist/bin/next');
  const nextProc = spawn(
    process.execPath,
    [nextBin, 'dev', '-p', String(DEMO_PORT), '-H', '127.0.0.1'],
    {
      cwd: path.resolve(__dirname, '../..'),
      env: {
        ...process.env,
        NODE_ENV: 'development',
        NEXT_TELEMETRY_DISABLED: '1',
        NEXT_PUBLIC_ENABLE_VOICE_LED_DEMO: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let browserHandle: any = null;
  const consoleErrors: string[] = [];
  try {
    await waitForNextReady(`${BASE_URL}/en/demo`);
    browserHandle = await launchOfflineLabBrowser({ viewport: { width: 1440, height: 960 } });
    const page = await browserHandle.context.newPage();
    page.setDefaultTimeout(60_000);
    page.on('pageerror', (err: Error) => consoleErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg: any) => {
      if (msg.type() === 'error') consoleErrors.push(`console.error: ${msg.text()}`);
    });

    // Generate the exact fixture 1920x1080 panel screenshot + 6.62s MP3 narration matching run-vertical-demo-e2e
    const fixtureMp3Path = path.join(OUT_DIR, 'fixture_narration_6_62s.mp3');
    execFileSync(
      ffmpegPath,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        "aevalsrc='0.35*sin(2*PI*240*t)*lt(t,2.2) + 0.35*sin(2*PI*360*t)*gte(t,2.2)*lt(t,4.5) + 0.35*sin(2*PI*480*t)*gte(t,4.5)':s=48000:d=6.60",
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
        fixtureMp3Path,
      ],
      { stdio: 'pipe' }
    );
    const fixtureMp3Probe = runFfprobeJson(fixtureMp3Path);
    const fixtureMp3Dur = Number(fixtureMp3Probe.format?.duration || 6.62);

    const fixturePngPath = path.join(OUT_DIR, 'fixture_pulseflow_1920x1080.png');
    await page.setContent(`<html><body style="margin:0"><canvas id="c" width="1920" height="1080"></canvas></body></html>`);
    const fixturePngDataUrl: string = await page.evaluate(() => {
      const c = document.getElementById('c') as HTMLCanvasElement;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, 1920, 1080);
      ctx.fillStyle = '#0B1220';
      ctx.fillRect(0, 0, 400, 1080);
      ctx.fillStyle = '#38BDF8';
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText('PulseFlow', 48, 96);

      ctx.fillStyle = '#16253D';
      ctx.fillRect(460, 65, 920, 450);
      ctx.strokeStyle = '#0EA5E9';
      ctx.lineWidth = 6;
      ctx.strokeRect(460, 65, 920, 450);
      ctx.fillStyle = '#7DD3FC';
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText('GLOBAL UPTIME CLUSTER', 520, 155);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 148px sans-serif';
      ctx.fillText('99.98%', 520, 325);
      ctx.fillStyle = '#34D399';
      ctx.font = 'bold 44px sans-serif';
      ctx.fillText('ALL 14 REGIONS HEALTHY', 520, 425);

      ctx.fillStyle = '#0D2B2A';
      ctx.fillRect(998, 518, 845, 497);
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 6;
      ctx.strokeRect(998, 518, 845, 497);
      ctx.fillStyle = '#6EE7B7';
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText('P95 EDGE LATENCY', 1058, 608);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 156px sans-serif';
      ctx.fillText('12ms', 1058, 775);
      ctx.fillStyle = '#10B981';
      for (let i = 0; i < 6; i++) {
        const bh = 80 + i * 24;
        ctx.fillRect(1058 + i * 115, 965 - bh, 72, bh);
      }
      return c.toDataURL('image/png');
    });
    fs.writeFileSync(fixturePngPath, Buffer.from(fixturePngDataUrl.split(',')[1], 'base64'));

    // Also capture 3 REAL live application screenshots before entering /en/demo export flow
    const realShotPaths = [
      path.join(OUT_DIR, 'real_shot_1_home_en.png'),
      path.join(OUT_DIR, 'real_shot_2_home_ar.png'),
      path.join(OUT_DIR, 'real_shot_3_demo_studio.png'),
    ];
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE_URL}/en`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: realShotPaths[0] });

    await page.goto(`${BASE_URL}/ar`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: realShotPaths[1] });

    // -----------------------------------------------------------------------
    // ACCEPTANCE RUN 1: Same Fixture Input Through /en/demo UI -> WebCodecs MP4
    // -----------------------------------------------------------------------
    console.log('2. Running Acceptance Run 1 via /en/demo UI (1920x1080 fixture + 6.62s narration)...');
    await page.goto(`${BASE_URL}/en/demo`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="voice-led-demo-workspace"]');
    await page.waitForSelector('[data-testid="prompt-first-panel"]');
    await page.locator('[data-testid="demo-mode-advanced"]').click();
    await page.waitForSelector('[data-testid="demo-script-input"]');
    // Reset console errors accumulated from external assets blocked on /en and /ar marketing pages;
    // all subsequent errors on the isolated /demo surface remain strictly asserted as 0.
    consoleErrors.length = 0;
    // Capture Shot 3 real screenshot of the live /demo surface itself!
    await page.screenshot({ path: realShotPaths[2] });

    await page.locator('[data-testid="demo-audio-input"]').setInputFiles(fixtureMp3Path);
    await page.waitForSelector('[data-testid="demo-audio-duration"]');

    await page.locator('[data-testid="demo-script-input"]').fill(
      'Monitor global cluster uptime across regions.\nInspect P95 edge latency charts in milliseconds.\nShip clean vertical product walkthroughs effortlessly.'
    );
    await page.waitForSelector('[data-testid="demo-segments-list"]');

    // Upload the 1920x1080 fixture screenshot 3 times in explicit shot order matching 3 sentences
    await page.locator('[data-testid="demo-screenshots-input"]').setInputFiles([
      fixturePngPath,
      fixturePngPath,
      fixturePngPath,
    ]);
    await page.waitForSelector('[data-testid="demo-shot-card-2"]');

    // Set Shot #1 focus onto Panel 1 (GLOBAL UPTIME CLUSTER + 99.98% + ALL 14 REGIONS HEALTHY)
    // Remember SceneCompiler automatically snaps & pads, giving >= 3.5% margin so zero characters clip!
    await setReactNumberInput(page, 'demo-shot-0-crop-x', 24);
    await setReactNumberInput(page, 'demo-shot-0-crop-y', 6);
    await setReactNumberInput(page, 'demo-shot-0-crop-width', 48);
    await setReactNumberInput(page, 'demo-shot-0-crop-height', 42);

    // Set Shot #2 focus onto Panel 2 (P95 EDGE LATENCY + 12ms + 6 green bars)
    await setReactNumberInput(page, 'demo-shot-1-crop-x', 52);
    await setReactNumberInput(page, 'demo-shot-1-crop-y', 48);
    await setReactNumberInput(page, 'demo-shot-1-crop-width', 44);
    await setReactNumberInput(page, 'demo-shot-1-crop-height', 46);

    // Shot #3 uses Full Frame (check 77px floor blocks Full Frame until explicit per-shot override is toggled)
    await page.locator('[data-testid="demo-shot-2-snap-full"]').click();
    await page.waitForSelector('[data-testid="demo-audit-status"]');

    // Click Auto-Pad if any detected bounding region flagged clipping on a tight crop
    for (let fixAttempt = 0; fixAttempt < 3; fixAttempt++) {
      const fixBtn = page.locator('[data-testid="demo-fix-clip-0"]');
      if (await fixBtn.count()) {
        await fixBtn.click();
        await page.waitForTimeout(100);
      } else {
        break;
      }
    }
    const auditBeforeOverride = await page.locator('[data-testid="demo-audit-status"]').innerText();
    if (auditBeforeOverride.includes('PRIMARY_TEXT') || auditBeforeOverride.includes('minimum on 1920px')) {
      assert.strictEqual(
        await page.locator('[data-testid="demo-export-btn"]').isDisabled(),
        true,
        'Sub-77px manual Full Frame must block export until explicit per-shot override is enabled'
      );
      await page.locator('[data-testid="demo-shot-2-override-floor"]').check();
      await page.waitForTimeout(100);
    }
    const auditText = await page.locator('[data-testid="demo-audit-status"]').innerText();
    assert.ok(
      auditText.includes('Pre-Export Crop Audit Passed'),
      `Expected passing pre-export crop audit before WebCodecs export, got: ${auditText}`
    );

    // Export through real WebCodecs pipeline
    await page.locator('[data-testid="demo-export-btn"]').click();
    await page.waitForSelector('[data-testid="demo-download-link"]', { timeout: 60_000 });

    const fixtureOutMp4 = path.join(OUT_DIR, 'demo_surface_fixture_9_16.mp4');
    await exportBlobFromDownloadLink(page, '[data-testid="demo-download-link"]', fixtureOutMp4);

    const probe1 = runFfprobeJson(fixtureOutMp4);
    const v1 = (probe1.streams || []).find((s: any) => s.codec_type === 'video');
    const a1 = (probe1.streams || []).find((s: any) => s.codec_type === 'audio');
    assert.strictEqual(Number(v1.width), 1080);
    assert.strictEqual(Number(v1.height), 1920);
    assert.ok(a1, 'Exported fixture MP4 must contain AAC audio stream');
    const dur1 = Number(probe1.format?.duration || 0);
    assert.ok(
      dur1 >= fixtureMp3Dur - 0.02 && Math.abs(dur1 - fixtureMp3Dur) <= 0.15,
      `Demo surface fixture duration (${dur1.toFixed(3)}s) must match uploaded MP3 (${fixtureMp3Dur.toFixed(3)}s) without trimming tail`
    );

    const f1Frames = {
      s1_mid: path.join(OUT_DIR, 'demo_fixture_s1_1_10s.png'),
      cut1_before: path.join(OUT_DIR, 'demo_fixture_cut1_before_2_00s.png'),
      cut1_after: path.join(OUT_DIR, 'demo_fixture_cut1_after_2_50s.png'),
      s2_mid: path.join(OUT_DIR, 'demo_fixture_s2_3_35s.png'),
      s3_mid: path.join(OUT_DIR, 'demo_fixture_s3_5_50s.png'),
    };
    extractFramePng(fixtureOutMp4, 1.1, f1Frames.s1_mid);
    extractFramePng(fixtureOutMp4, 2.0, f1Frames.cut1_before);
    extractFramePng(fixtureOutMp4, 2.5, f1Frames.cut1_after);
    extractFramePng(fixtureOutMp4, 3.35, f1Frames.s2_mid);
    extractFramePng(fixtureOutMp4, 5.5, f1Frames.s3_mid);
    assert.notStrictEqual(
      Buffer.compare(fs.readFileSync(f1Frames.cut1_before), fs.readFileSync(f1Frames.cut1_after)),
      0,
      'Fixture cut point must switch cleanly across sentence 1 -> 2'
    );
    console.log(
      `  [PASS 2] Acceptance Run 1 exported & probed: ${fixtureOutMp4} (${v1.width}x${v1.height}, audio=${a1.codec_name}, dur=${dur1.toFixed(2)}s)`
    );

    // -----------------------------------------------------------------------
    // ACCEPTANCE RUN 2: Real Recording (public/generated_audio/1.mp3) + 3 Real App Screenshots
    // -----------------------------------------------------------------------
    console.log('3. Running Acceptance Run 2 via /en/demo UI (real MP3 recording + 3 real screenshots)...');
    const realAudioPath = path.resolve(__dirname, '../../public/generated_audio/1.mp3');
    const realAudioProbe = runFfprobeJson(realAudioPath);
    const realAudioDur = Number(realAudioProbe.format?.duration || 6.4);

    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('[data-testid="voice-led-demo-workspace"]');
    await page.locator('[data-testid="demo-mode-advanced"]').click();
    await page.waitForSelector('[data-testid="demo-script-input"]');

    await page.locator('[data-testid="demo-audio-input"]').setInputFiles(realAudioPath);
    await page.waitForSelector('[data-testid="demo-audio-duration"]');

    await page.locator('[data-testid="demo-screenshots-input"]').setInputFiles(realShotPaths);
    await page.waitForSelector('[data-testid="demo-shot-card-2"]');
    await page.waitForSelector('[data-testid="demo-audit-status"]');

    // Confirm export is BLOCKED when no script / transcript is provided (captions must not vanish)
    const missingCapAudit = await page.locator('[data-testid="demo-audit-status"]').innerText();
    assert.ok(
      missingCapAudit.includes('Missing captions'),
      `Expected missing captions block before script entry, got: ${missingCapAudit}`
    );
    assert.strictEqual(
      await page.locator('[data-testid="demo-export-btn"]').isDisabled(),
      true,
      'Export button must remain disabled when captions/transcript are missing'
    );

    // Supply the narration script -> captions derive cleanly and dedupe banner confirms dropped locale duplicate
    await page.locator('[data-testid="demo-script-input"]').fill(
      'Open the workspace in English. Configure audio timing cleanly. Preview and export crisp vertical reels.'
    );
    await page.waitForSelector('[data-testid="demo-segments-list"]');
    await page.waitForSelector('[data-testid="demo-dedupe-banner"]');
    const dedupeText = await page.locator('[data-testid="demo-dedupe-banner"]').innerText();
    assert.ok(
      dedupeText.includes('real_shot_2_home_ar'),
      `Expected dedupe banner to report dropping real_shot_2_home_ar, got: ${dedupeText}`
    );

    for (let fixAttempt = 0; fixAttempt < 4; fixAttempt++) {
      const fixBtn = page.locator('[data-testid="demo-fix-clip-0"]');
      if (await fixBtn.count()) {
        await fixBtn.click();
        await page.waitForTimeout(100);
      } else {
        break;
      }
    }

    const metricsSummary = await page.locator('[data-testid="demo-shot-metrics"]').innerText();
    console.log('  [RUN 2 METRICS]\n' + metricsSummary.split('\n').map((l: string) => `    ${l}`).join('\n'));
    const droppedUnreadableBanner = page.locator('[data-testid="demo-unreadable-dropped-banner"]');
    if (await droppedUnreadableBanner.count()) {
      console.log('  [RUN 2 DROPPED UNREADABLE]\n    ' + (await droppedUnreadableBanner.innerText()).replace(/\n/g, ' | '));
    }
    assert.ok(
      metricsSummary.includes('crop_fill') && !metricsSummary.includes('real_shot_2_home_ar'),
      `Expected single-block crop_fill preference and locale dedupe in Run 2 metrics:\n${metricsSummary}`
    );

    // Export through real WebCodecs pipeline
    await page.locator('[data-testid="demo-export-btn"]').click();
    await page.waitForSelector('[data-testid="demo-download-link"]', { timeout: 60_000 });

    const realOutMp4 = path.join(OUT_DIR, 'demo_surface_real_3shots_9_16.mp4');
    await exportBlobFromDownloadLink(page, '[data-testid="demo-download-link"]', realOutMp4);

    const probe2 = runFfprobeJson(realOutMp4);
    const v2 = (probe2.streams || []).find((s: any) => s.codec_type === 'video');
    const a2 = (probe2.streams || []).find((s: any) => s.codec_type === 'audio');
    assert.strictEqual(Number(v2.width), 1080);
    assert.strictEqual(Number(v2.height), 1920);
    assert.ok(a2, 'Real run MP4 must contain AAC audio track');
    const dur2 = Number(probe2.format?.duration || 0);
    assert.ok(
      dur2 >= realAudioDur - 0.015 && Math.abs(dur2 - realAudioDur) <= 0.08,
      `Real run MP4 duration (${dur2.toFixed(3)}s) must match real MP3 (${realAudioDur.toFixed(3)}s) without trimming tail`
    );

    const f2Frames = {
      s1: path.join(OUT_DIR, 'demo_real_s1_1_00s.png'),
      s2: path.join(OUT_DIR, 'demo_real_s2_3_20s.png'),
      s3: path.join(OUT_DIR, 'demo_real_s3_5_30s.png'),
    };
    extractFramePng(realOutMp4, 1.0, f2Frames.s1);
    extractFramePng(realOutMp4, 3.2, f2Frames.s2);
    extractFramePng(realOutMp4, 5.3, f2Frames.s3);
    assert.notStrictEqual(
      Buffer.compare(fs.readFileSync(f2Frames.s1), fs.readFileSync(f2Frames.s2)),
      0,
      'Real 3-shot run must switch cleanly from Shot 1 to Shot 2'
    );
    assert.notStrictEqual(
      Buffer.compare(fs.readFileSync(f2Frames.s2), fs.readFileSync(f2Frames.s3)),
      0,
      'Real 3-shot run must switch cleanly from Shot 2 to Shot 3'
    );
    const unexpectedErrors = consoleErrors.filter(
      (msg) => !msg.includes('ERR_BLOCKED_BY_CLIENT') && !msg.includes('caret-color')
    );
    assert.strictEqual(
      unexpectedErrors.length,
      0,
      `Unexpected browser console errors: ${unexpectedErrors.join('; ')}`
    );

    console.log(
      `  [PASS 3] Acceptance Run 2 exported & probed: ${realOutMp4} (${v2.width}x${v2.height}, realMp3=${realAudioDur.toFixed(3)}s, mp4=${dur2.toFixed(3)}s)`
    );
    console.log(`ALL /demo ACCEPTANCE OUTPUTS WRITTEN TO: ${OUT_DIR}`);
  } finally {
    if (browserHandle) await browserHandle.close();
    await stopChildProcess(nextProc);
  }
}

runDemoSurfaceE2E()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('/demo SURFACE E2E FAILED:', err);
    process.exit(1);
  });
