import assert from 'node:assert';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as jwt from 'jsonwebtoken';

const { launchOfflineLabBrowser } = require(
  path.resolve(__dirname, '../../scripts/video-lab/browser-launcher.js')
);
const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;

const OUT_DIR = path.join(os.tmpdir(), 'muejam-prompt-first-live-zero-shot');
const PORT = Number(process.env.PROMPT_FIRST_ZERO_PORT || 3119);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TEST_USER_ID = '22222222-2222-4222-8222-222222222222';
const JWT_SECRET_KEY = 'prompt-first-zero-local-jwt-secret-key';

function mintTestJwt(userId: string): string {
  return jwt.sign(
    {
      sub: userId,
      'https://hasura.io/jwt/claims': {
        'x-hasura-user-id': userId,
        'x-hasura-default-role': 'user',
        'x-hasura-allowed-roles': ['user'],
      },
    },
    JWT_SECRET_KEY,
    { algorithm: 'HS256', expiresIn: '2h' }
  );
}

function runFfprobeJson(filePath: string): any {
  return JSON.parse(
    execFileSync(
      ffprobePath,
      ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath],
      { encoding: 'utf8' }
    )
  );
}

function extractFramePng(mp4Path: string, timestampSec: number, outPngPath: string): void {
  execFileSync(
    ffmpegPath,
    ['-y', '-ss', timestampSec.toFixed(3), '-i', mp4Path, '-frames:v', '1', outPngPath],
    { stdio: 'pipe' }
  );
}

function measureMp4FrameDiff(mp4Path: string, tA: number, tB: number): number {
  const fA = path.join(OUT_DIR, '_diff_a.rgb');
  const fB = path.join(OUT_DIR, '_diff_b.rgb');
  try {
    execFileSync(ffmpegPath, ['-y', '-ss', tA.toFixed(3), '-i', mp4Path, '-frames:v', '1', '-s', '108x192', '-pix_fmt', 'rgb24', '-f', 'rawvideo', fA], { stdio: 'pipe' });
    execFileSync(ffmpegPath, ['-y', '-ss', tB.toFixed(3), '-i', mp4Path, '-frames:v', '1', '-s', '108x192', '-pix_fmt', 'rgb24', '-f', 'rawvideo', fB], { stdio: 'pipe' });
    const a = fs.readFileSync(fA);
    const b = fs.readFileSync(fB);
    let sum = 0;
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) sum += Math.abs(a[i] - b[i]);
    return n > 0 ? Number((sum / n).toFixed(3)) : 0;
  } finally {
    try { fs.unlinkSync(fA); } catch {}
    try { fs.unlinkSync(fB); } catch {}
  }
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
  throw new Error(`Timed out waiting for Next.js at ${url}`);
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

async function main() {
  console.log('=== LIVE 30s Zero-Screenshot Animated Motion Acceptance Run ===');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const envClean: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'development',
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_ENABLE_VOICE_LED_DEMO: 'true',
    HASURA_GRAPHQL_JWT_SECRET: JSON.stringify({ type: 'HS256', key: JWT_SECRET_KEY }),
  };

  const nextBin = path.resolve(__dirname, '../../node_modules/next/dist/bin/next');
  const nextProc = spawn(
    process.execPath,
    [nextBin, 'dev', '-p', String(PORT), '-H', '127.0.0.1'],
    {
      cwd: path.resolve(__dirname, '../..'),
      env: envClean,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let browserHandle: any = null;
  try {
    await waitForNextReady(`${BASE_URL}/ar/demo`);
    browserHandle = await launchOfflineLabBrowser({ viewport: { width: 1440, height: 960 } });
    const context = browserHandle.context;
    const page = await context.newPage();
    page.setDefaultTimeout(180_000);

    const token = mintTestJwt(TEST_USER_ID);
    await context.addCookies([
      { name: 'token', value: token, domain: '127.0.0.1', path: '/' },
    ]);
    await context.addInitScript(
      (init: { uid: string; tok: string }) => {
        localStorage.setItem(
          'user',
          JSON.stringify({
            id: init.uid,
            email: 'pfzero@muejam.local',
            displayName: 'Zero-Shot Motion Test',
            role: 'user',
            emailVerified: true,
          })
        );
        localStorage.setItem('token', init.tok);
        localStorage.setItem('cookie_consent', 'true');
      },
      { uid: TEST_USER_ID, tok: token }
    );

    await context.route('**/*', async (route: any) => {
      const parsed = new URL(route.request().url());
      if (
        parsed.pathname === '/api/usage' ||
        parsed.pathname === '/api/user/limits' ||
        parsed.pathname === '/api/user/subscription'
      ) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            active: true,
            plan: 'pro',
            status: 'active',
            credits_remaining: 5000,
            charsUsed: 0,
            projectsCount: 1,
          }),
        });
      }
      return route.continue();
    });

    let sttCallCount = 0;
    let sttResponseInfo: any = null;
    page.on('request', (req: any) => {
      if (req.url().includes('/api/transcript') && req.method() === 'POST') {
        sttCallCount += 1;
      }
    });
    page.on('response', async (res: any) => {
      if (res.url().includes('/api/transcript') && res.request().method() === 'POST') {
        try {
          const json = await res.json();
          sttResponseInfo = { status: res.status(), body: json };
        } catch {
          sttResponseInfo = { status: res.status(), body: null };
        }
      }
    });

    await page.goto(`${BASE_URL}/ar/demo`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="prompt-first-panel"]');

    const brief =
      'اصنع فيديو إعلانياً حركياً باللغة العربية لمدة 30 ثانية بدون لقطات شاشة يعرّف بصنّاع المحتوى على منصة معجم ستوديو: كيف تتحول الفكرة إلى فيديو جاهز بنصوص عربية متحركة ومشاهد احترافية قابلة للتعديل الكامل.';

    await page.locator('[data-testid="prompt-first-brief"]').fill(brief);
    await page.locator('[data-testid="prompt-first-length-30"]').click();

    // Ensure primary button is ENABLED with ZERO screenshots!
    const btnDisabledWithZeroShots = await page.locator('[data-testid="prompt-first-primary-btn"]').isDisabled();
    assert.strictEqual(btnDisabledWithZeroShots, false, 'Primary button must be enabled with zero screenshots');

    const estimatedBeforeText = await page
      .locator('[data-testid="prompt-first-estimated-cost"]')
      .innerText();
    console.log('Estimated Cost BEFORE:', estimatedBeforeText);

    // Prepare (zero Vision calls, DeepSeek script + Arabic voice ranking)
    const prepResPromise = page.waitForResponse(
      (r: any) => r.url().includes('/api/demo/prompt-first/prepare') && r.request().method() === 'POST',
      { timeout: 120_000 }
    );
    await page.locator('[data-testid="prompt-first-primary-btn"]').click();
    const prepRes = await prepResPromise;
    const prepJson = await prepRes.json();
    assert.strictEqual(prepRes.status(), 200, `Prepare HTTP ${prepRes.status()}: ${JSON.stringify(prepJson)}`);

    await page.waitForSelector('[data-testid="prompt-first-script-editor"]');
    const editableScript = await page.locator('[data-testid="prompt-first-script-editor"]').inputValue();
    console.log('Generated Script:\n' + editableScript);

    // Build (ElevenLabs TTS with character alignment -> ZERO STT calls -> Procedural Animated Motion Scenes)
    const ttsResPromise = page.waitForResponse(
      (r: any) => r.url().includes('/api/demo/prompt-first/tts') && r.request().method() === 'POST',
      { timeout: 120_000 }
    );
    await page.locator('[data-testid="prompt-first-primary-btn"]').click();
    const ttsRes = await ttsResPromise;
    const ttsJson = await ttsRes.json();
    assert.strictEqual(ttsRes.status(), 200, `TTS HTTP ${ttsRes.status()}: ${JSON.stringify(ttsJson)}`);
    assert.strictEqual(ttsJson.sttCalled, false, 'TTS route must report sttCalled: false');
    assert.strictEqual(ttsJson.timingSource, 'elevenlabs_alignment', 'Expected timingSource=elevenlabs_alignment');

    await page.waitForSelector('[data-testid="demo-audit-status"]', { timeout: 180_000 });
    await page.waitForFunction(
      () => {
        const s = document.querySelector('[data-testid="prompt-first-primary-btn"]');
        return s && !(s as HTMLButtonElement).disabled && !s.textContent?.includes('جارٍ');
      },
      { timeout: 180_000 }
    );

    const actualCostText = await page.locator('[data-testid="prompt-first-actual-cost"]').innerText();
    const auditText = await page.locator('[data-testid="demo-audit-status"]').innerText();
    const shotMetricsText = await page.locator('[data-testid="demo-shot-metrics"]').innerText();
    const captionChunks = await page
      .locator('[data-testid="demo-caption-chunks"] [data-testid^="demo-caption-chunk-"]')
      .allTextContents()
      .catch(() => [] as string[]);

    const timingBadgeText = await page.locator('[data-testid="demo-timing-source"]').innerText().catch(() => '');
    console.log('STT /api/transcript call count:', sttCallCount, sttResponseInfo ? `(HTTP ${sttResponseInfo.status})` : '(0 calls)');
    console.log('Timing Source:', timingBadgeText || ttsJson.timingSource);
    console.log('Saved STT (est.):', {
      latencyMs: ttsJson.savedSttLatencyMs,
      costUsd: ttsJson.savedSttCostUsd,
      credits: ttsJson.savedSttCredits,
    });
    assert.strictEqual(sttCallCount, 0, 'Generated-narration run must make ZERO /api/transcript STT calls!');
    console.log('Audit:', auditText);
    console.log('Shot Metrics:\n' + shotMetricsText);
    console.log('Caption Chunks (' + captionChunks.length + '):\n' + captionChunks.join('\n'));
    console.log('Actual Cost:\n' + actualCostText);

    assert.ok(auditText.includes('Pre-Export Crop Audit Passed'), `Audit failed: ${auditText}`);
    assert.ok(shotMetricsText.includes('Animated Motion Scene'), 'Expected animated motion scenes');
    assert.ok(shotMetricsText.includes('layers='), 'Expected layer count reported per scene');

    // Capture caption chunks from React UI DOM or handoff dry-run — trigger export first
    await page.locator('[data-testid="demo-export-btn"]').click();
    const exportErrVisible = await Promise.race([
      page.waitForSelector('[data-testid="demo-download-link"]', { timeout: 300_000 }).then(() => false),
      page.waitForSelector('[data-testid="demo-export-error"]', { timeout: 300_000 }).then(() => true),
    ]);
    if (exportErrVisible) {
      const errTxt = await page.locator('[data-testid="demo-export-error"]').innerText();
      throw new Error(`Export blocked with error: ${errTxt}`);
    }

    const outMp4 = path.join(OUT_DIR, 'zero_screenshot_motion_30s.mp4');
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.locator('[data-testid="demo-download-link"]').click(),
    ]);
    await download.saveAs(outMp4);

    const probe = runFfprobeJson(outMp4);
    const vStream = (probe.streams || []).find((s: any) => s.codec_type === 'video');
    const aStream = (probe.streams || []).find((s: any) => s.codec_type === 'audio');
    const exportDurSec = Number(probe.format?.duration || 0);
    const narrationDurSec = Number(ttsJson.durationSec || 0);

    // Extract one crisp PNG frame at the midpoint of every single scene (S1..S6) so all layouts/backgrounds can be inspected visually
    const sceneLines: string[] = shotMetricsText.split('\n').filter(Boolean);
    const sceneFramePaths: string[] = [];
    for (let sIdx = 0; sIdx < sceneLines.length; sIdx++) {
      const m = sceneLines[sIdx].match(/\[([\d.]+)s→([\d.]+)s\]/);
      if (!m) continue;
      const tStart = Number(m[1]);
      const tEnd = Number(m[2]);
      const tMid = Math.max(0.4, Math.min(exportDurSec - 0.3, tStart + (tEnd - tStart) * 0.45));
      const fPath = path.join(OUT_DIR, `zs_scene_${sIdx + 1}.png`);
      extractFramePng(outMp4, tMid, fPath);
      sceneFramePaths.push(fPath);
    }

    // Assert NO two consecutive scenes share layout or background, and maximize unique variety across all scenes
    const parsedLayouts = sceneLines.map((l: string) => l.match(/layout=([^\s|]+)/)?.[1] || '');
    const parsedBgs = sceneLines.map((l: string) => l.match(/bg=([^\s|]+)/)?.[1] || '');
    for (let i = 1; i < sceneLines.length; i++) {
      assert.notStrictEqual(parsedLayouts[i], parsedLayouts[i - 1], `Consecutive scenes S${i} and S${i + 1} share layout=${parsedLayouts[i]}`);
      assert.notStrictEqual(parsedBgs[i], parsedBgs[i - 1], `Consecutive scenes S${i} and S${i + 1} share bg=${parsedBgs[i]}`);
    }
    assert.ok(new Set(parsedLayouts).size >= Math.min(6, sceneLines.length), `Expected >=${Math.min(6, sceneLines.length)} unique layouts, got: ${parsedLayouts.join(', ')}`);
    assert.ok(new Set(parsedBgs).size >= Math.min(8, sceneLines.length), `Expected >=${Math.min(8, sceneLines.length)} unique backgrounds, got: ${parsedBgs.join(', ')}`);

    extractFramePng(outMp4, 0.6, path.join(OUT_DIR, 'zs_frame_0_6s.png'));
    extractFramePng(outMp4, Math.min(exportDurSec - 1, exportDurSec * 0.35), path.join(OUT_DIR, 'zs_frame_mid1.png'));
    extractFramePng(outMp4, Math.min(exportDurSec - 1, exportDurSec * 0.65), path.join(OUT_DIR, 'zs_frame_mid2.png'));
    extractFramePng(outMp4, Math.max(0.5, exportDurSec - 1.2), path.join(OUT_DIR, 'zs_frame_end.png'));

    const motionDiffs = [
      { window: '0.4s->1.2s', avgPixelDiff: measureMp4FrameDiff(outMp4, 0.4, 1.2) },
      { window: 'mid->mid+0.8s', avgPixelDiff: measureMp4FrameDiff(outMp4, exportDurSec * 0.45, Math.min(exportDurSec - 0.3, exportDurSec * 0.45 + 0.8)) },
      { window: 'end-2.0->end-0.8', avgPixelDiff: measureMp4FrameDiff(outMp4, Math.max(0.5, exportDurSec - 2.0), Math.max(0.8, exportDurSec - 0.8)) },
    ];
    console.log('Exported MP4 Motion Pixel Diffs:', motionDiffs);

    const volRes = spawnSync(
      ffmpegPath,
      ['-i', outMp4, '-af', 'volumedetect', '-vn', '-f', 'null', process.platform === 'win32' ? 'NUL' : '/dev/null'],
      { encoding: 'utf8' }
    );
    const volText = `${volRes.stdout || ''}\n${volRes.stderr || ''}`;
    const meanMatch = volText.match(/mean_volume:\s*([-\d.]+)\s*dB/);
    const maxMatch = volText.match(/max_volume:\s*([-\d.]+)\s*dB/);

    const handoffReady = !(await page.locator('[data-testid="demo-open-in-studio-btn"]').isDisabled());

    const report = {
      brief,
      script: editableScript,
      voiceUsed: {
        voiceId: ttsJson.voiceId,
        voiceName: ttsJson.voiceName,
        modelId: ttsJson.modelId,
        characters: ttsJson.characters,
      },
      sttCalled: Boolean(sttResponseInfo),
      sttStatus: sttResponseInfo?.status ?? null,
      sttSegmentsCount: Array.isArray(sttResponseInfo?.body?.segments) ? sttResponseInfo.body.segments.length : 0,
      sttWordsCount: Array.isArray(sttResponseInfo?.body?.segments)
        ? sttResponseInfo.body.segments.reduce((acc: number, s: any) => acc + (Array.isArray(s.words) ? s.words.length : 0), 0)
        : 0,
      actualCostAfter: actualCostText,
      auditText,
      shotList: shotMetricsText.split('\n').filter(Boolean),
      captionChunks,
      motionDiffs,
      narrationDurationSec: narrationDurSec,
      exportDurationSec: exportDurSec,
      durationDiffSec: Number(Math.abs(exportDurSec - narrationDurSec).toFixed(3)),
      videoStream: vStream ? `${vStream.width}x${vStream.height} @ ${vStream.r_frame_rate}` : 'missing',
      audioStream: aStream ? `${aStream.codec_name} ${aStream.sample_rate}Hz` : 'missing',
      audioVolume: {
        meanVolumeDb: meanMatch ? Number(meanMatch[1]) : null,
        maxVolumeDb: maxMatch ? Number(maxMatch[1]) : null,
      },
      handoffButtonEnabled: handoffReady,
      outMp4,
    };

    fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
    console.log('=== ZERO-SHOT REPORT WRITTEN ===');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (browserHandle?.browser) await browserHandle.browser.close().catch(() => {});
    await stopChildProcess(nextProc);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
