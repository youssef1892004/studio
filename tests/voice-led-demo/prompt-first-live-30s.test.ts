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

const OUT_DIR = path.join(os.tmpdir(), 'muejam-prompt-first-live-30s');
const PORT = Number(process.env.PROMPT_FIRST_LIVE_PORT || 3118);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TEST_USER_ID = '22222222-2222-4222-8222-222222222222';
const JWT_SECRET_KEY = 'prompt-first-live-30s-local-jwt-secret-key';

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
  console.log('=== LIVE 30s Arabic Prompt-First Acceptance Run (Real Providers, Single Run) ===');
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
      {
        name: 'token',
        value: token,
        domain: '127.0.0.1',
        path: '/',
      },
    ]);
    await context.addInitScript(
      (init: { uid: string; tok: string }) => {
        localStorage.setItem(
          'user',
          JSON.stringify({
            id: init.uid,
            email: 'pf30s@muejam.local',
            displayName: 'Prompt-First Acceptance',
            role: 'user',
            emailVerified: true,
          })
        );
        localStorage.setItem('token', init.tok);
        localStorage.setItem('cookie_consent', 'true');
      },
      { uid: TEST_USER_ID, tok: token }
    );

    // Prevent AuthContext subscription check from hitting unmocked Hasura and redirecting to /login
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

    // Capture 2 real distinct Arabic UI screenshots of the local app
    const shot1Path = path.join(OUT_DIR, 'real_ar_home.png');
    const shot2Path = path.join(OUT_DIR, 'real_ar_pricing.png');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE_URL}/ar`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: shot1Path });

    await page.goto(`${BASE_URL}/ar/pricing`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: shot2Path });

    // Visit /ar/demo in Prompt-First mode (NEVER touch the advanced form!)
    await page.goto(`${BASE_URL}/ar/demo`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="prompt-first-panel"]');

    const brief =
      'اصنع فيديو إعلانياً احترافياً باللغة العربية لمدة 30 ثانية يعرض منصة معجم الظاهرة في لقطتي الواجهة والأسعار، مع الإشارة إلى ميزة الربط المباشر مع Shopify.';

    await page.locator('[data-testid="prompt-first-brief"]').fill(brief);
    await page.locator('[data-testid="prompt-first-length-30"]').click();
    await page.locator('[data-testid="prompt-first-screenshots-input"]').setInputFiles([
      shot1Path,
      shot2Path,
    ]);
    await page.waitForSelector('[data-testid="prompt-first-shot-chip-1"]');

    const estimatedBeforeText = await page
      .locator('[data-testid="prompt-first-estimated-cost"]')
      .innerText();
    console.log('Estimated Cost BEFORE paid calls:', estimatedBeforeText);

    // Click #1: Prepare (Vision + DeepSeek + Voice Ranking)
    const prepResPromise = page.waitForResponse(
      (r: any) => r.url().includes('/api/demo/prompt-first/prepare') && r.request().method() === 'POST',
      { timeout: 120_000 }
    );
    await page.locator('[data-testid="prompt-first-primary-btn"]').click();
    const prepRes = await prepResPromise;
    const prepJson = await prepRes.json();
    assert.strictEqual(prepRes.status(), 200, `Prepare HTTP ${prepRes.status()}: ${JSON.stringify(prepJson)}`);

    await page.waitForSelector('[data-testid="prompt-first-script-editor"]');
    await page.waitForSelector('[data-testid="prompt-first-voice-card-0"]');

    const editableScript = await page.locator('[data-testid="prompt-first-script-editor"]').inputValue();
    const unsupportedNotice = await page
      .locator('[data-testid="prompt-first-unsupported-notice"]')
      .innerText()
      .catch(() => '');

    console.log('Editable Arabic Script:\n' + editableScript);
    console.log('Unsupported Notice:', unsupportedNotice || '(none)');
    console.log(
      'Suggested 3 Arabic Voices:',
      (prepJson.suggestedVoices || []).map((v: any) => `${v.displayNameAr} [${v.voiceId}] (${v.fitReasonAr})`)
    );
    console.log(`Total Available ElevenLabs Arabic Voices: ${(prepJson.allArabicVoices || []).length}`);

    // Capture /api/transcript calls to verify ZERO STT calls happen on ElevenLabs-generated narration
    let sttCallCount = 0;
    page.on('request', (req: any) => {
      if (req.url().includes('/api/transcript') && req.method() === 'POST') {
        sttCallCount += 1;
      }
    });

    // Capture /api/demo/stock-media responses to verify 1080x1920 transcode & <=20MB limit (Rule 6)
    const stockMediaResponses: any[] = [];
    page.on('response', async (res: any) => {
      if (res.url().includes('/api/demo/stock-media') && res.request().method() === 'POST') {
        try {
          const json = await res.json();
          stockMediaResponses.push({ status: res.status(), body: json });
        } catch {}
      }
    });

    // Accept the 1st suggested voice directly & click Build (TTS + Stock + SFX + Compile)
    const ttsResPromise = page.waitForResponse(
      (r: any) => r.url().includes('/api/demo/prompt-first/tts') && r.request().method() === 'POST',
      { timeout: 120_000 }
    );
    await page.locator('[data-testid="prompt-first-primary-btn"]').click();
    const ttsRes = await ttsResPromise;
    const ttsJson = await ttsRes.json();
    assert.strictEqual(ttsRes.status(), 200, `TTS HTTP ${ttsRes.status()}: ${JSON.stringify(ttsJson)}`);
    assert.strictEqual(ttsJson.sttCalled, false, 'TTS route must report sttCalled: false');
    assert.strictEqual(ttsJson.timingSource, 'elevenlabs_alignment', `Expected timingSource=elevenlabs_alignment, got ${ttsJson.timingSource}`);

    await page.waitForSelector('[data-testid="prompt-first-actual-cost"]', { timeout: 180_000 });
    await page.waitForSelector('[data-testid="demo-audit-status"]', { timeout: 180_000 });

    // Wait briefly for stock search + compile to settle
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
    const stockUsedText = await page
      .locator('[data-testid="demo-stock-used-list"]')
      .innerText()
      .catch(() => '(no stock used)');

    console.log('STT /api/transcript call count:', sttCallCount);
    console.log('Timing Source:', ttsJson.timingSource, '| Words:', Array.isArray(ttsJson.words) ? ttsJson.words.length : 0, '| Segments:', Array.isArray(ttsJson.segments) ? ttsJson.segments.length : 0);
    console.log('Saved STT (est.):', {
      latencyMs: ttsJson.savedSttLatencyMs,
      costUsd: ttsJson.savedSttCostUsd,
      credits: ttsJson.savedSttCredits,
    });
    assert.strictEqual(sttCallCount, 0, 'Generated-narration run must make ZERO /api/transcript STT calls!');
    console.log('Actual Cost Breakdown:\n' + actualCostText);
    console.log('Pre-Export Audit:', auditText);
    console.log('Shot List:\n' + shotMetricsText);
    console.log('Caption Chunks (' + captionChunks.length + '):\n' + captionChunks.join('\n'));
    console.log('Stock Used:\n' + stockUsedText);

    const THIN_POOL_MSG =
      'your screenshots are too small; capture a section of the page at higher zoom instead of the whole page.';

    // Verify Rule 6: Inspect transcoded stock video responses (stockBySegment[idx].video)
    const stockVideoChecks: any[] = [];
    for (const sm of stockMediaResponses) {
      const bySeg = sm.body?.stockBySegment || {};
      for (const [segIdx, entryVal] of Object.entries(bySeg) as Array<[string, any]>) {
        const videoCand = entryVal?.video;
        if (!videoCand) continue;
        const url: string = videoCand.downloadUrl || videoCand.previewUrl || '';
        const entry: any = {
          segIndex: Number(segIdx),
          id: videoCand.id,
          title: videoCand.title,
          url,
          reportedWidth: videoCand.width,
          reportedHeight: videoCand.height,
        };
        if (url.startsWith('/api/demo/')) {
          try {
            const r = await fetch(`${BASE_URL}${url}`);
            const buf = Buffer.from(await r.arrayBuffer());
            entry.httpStatus = r.status;
            entry.actualBytes = buf.length;
            entry.under20Mb = buf.length <= 20 * 1024 * 1024;
            if (r.ok && buf.length > 0) {
              const tmpClip = path.join(OUT_DIR, `stock_check_${stockVideoChecks.length}.mp4`);
              fs.writeFileSync(tmpClip, buf);
              const p = runFfprobeJson(tmpClip);
              const vs = (p.streams || []).find((s: any) => s.codec_type === 'video');
              entry.probedWidth = vs?.width ?? null;
              entry.probedHeight = vs?.height ?? null;
              entry.probedDurationSec = Number(p.format?.duration || 0);
              entry.is1080Vertical = vs?.width === 1080 && vs?.height === 1920;
            }
          } catch (err: any) {
            entry.probeError = String(err?.message || err);
          }
        }
        stockVideoChecks.push(entry);
      }
    }
    console.log('Stock Video Transcode Checks:', JSON.stringify(stockVideoChecks, null, 2));

    // If thin product pool fires, assert exact required message and stop cleanly
    if (auditText.includes(THIN_POOL_MSG)) {
      console.log('Thin product pool hard-stop triggered as designed with exact required message.');
      const report = {
        brief,
        script: editableScript,
        unsupportedNotice,
        thinProductPoolBlocked: true,
        exactMessagePresent: true,
        auditText,
        shotList: shotMetricsText.split('\n').filter(Boolean),
        stockUsed: stockUsedText,
        stockVideoChecks,
        actualCostAfter: actualCostText,
      };
      fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
      return;
    }

    assert.ok(auditText.includes('Pre-Export Crop Audit Passed'), `Export audit failed: ${auditText}`);
    assert.ok(
      !auditText.includes('share nearly identical framing'),
      `Consecutive duplicate framing warning detected: ${auditText}`
    );

    const stockCountMatch = stockUsedText.match(/Pixabay Stock Media Used \((\d+)\)/);
    const stockCount = stockCountMatch ? Number(stockCountMatch[1]) : 0;
    assert.strictEqual(stockCount, 0, `Expected 0 stock shots when brief does not request footage, got ${stockCount}: ${stockUsedText}`);
    assert.strictEqual(stockMediaResponses.length, 0, `Expected 0 /api/demo/stock-media calls when brief does not request footage, got ${stockMediaResponses.length}`);
    assert.ok(!auditText.includes('NODE_EXCEEDS_PARENT_FRAME'), `Found parent-frame clipping error: ${auditText}`);
    assert.ok(!auditText.includes('REPEATED_MOTION_LAYOUT'), `Found repeated motion layout: ${auditText}`);
    assert.ok(!auditText.includes('REPEATED_SCREENSHOT_BLOCK'), `Found repeated screenshot block: ${auditText}`);
    assert.ok(shotMetricsText.includes('Animated Motion Scene'), 'Expected animated motion scenes alongside real UI screenshots');

    for (const check of stockVideoChecks) {
      if (typeof check.actualBytes === 'number') {
        assert.strictEqual(check.under20Mb, true, `Stock video exceeded 20MB: ${JSON.stringify(check)}`);
      }
      if (check.probedWidth && check.probedHeight) {
        assert.strictEqual(check.is1080Vertical, true, `Stock video not 1080x1920: ${JSON.stringify(check)}`);
      }
    }

    // Export MP4 through official WebCodecs path
    await page.locator('[data-testid="demo-export-btn"]').click();
    await page.waitForSelector('[data-testid="demo-download-link"]', { timeout: 420_000 });

    const outMp4 = path.join(OUT_DIR, 'prompt_first_arabic_30s.mp4');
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

    // Confirm Handoff button is ready & clickable
    const handoffReady = !(await page.locator('[data-testid="demo-open-in-studio-btn"]').isDisabled());
    assert.strictEqual(handoffReady, true, '"افتح في الاستوديو" handoff button must be enabled');

    // Extract representative visual frames + EVERY individual scene midpoint frame + audio volumedetect
    extractFramePng(outMp4, 0.8, path.join(OUT_DIR, 'pf_frame_0_8s.png'));
    extractFramePng(outMp4, Math.min(exportDurSec - 1, exportDurSec * 0.35), path.join(OUT_DIR, 'pf_frame_mid1.png'));
    extractFramePng(outMp4, Math.min(exportDurSec - 1, exportDurSec * 0.65), path.join(OUT_DIR, 'pf_frame_mid2.png'));
    extractFramePng(outMp4, Math.max(0.5, exportDurSec - 1.2), path.join(OUT_DIR, 'pf_frame_end.png'));

    const shotLines = shotMetricsText.split('\n').filter(Boolean);
    const sceneFrames: string[] = [];
    for (let sIdx = 0; sIdx < shotLines.length; sIdx++) {
      const m = shotLines[sIdx].match(/\[(\d+\.\d+)s→(\d+\.\d+)s\]/);
      if (!m) continue;
      const tStart = Number(m[1]);
      const tEnd = Number(m[2]);
      const tMid = Math.min(Math.max(0.2, exportDurSec - 0.15), (tStart + tEnd) / 2);
      const outScenePng = path.join(OUT_DIR, `pf_scene_${sIdx + 1}.png`);
      extractFramePng(outMp4, tMid, outScenePng);
      sceneFrames.push(outScenePng);
    }

    const volRes = spawnSync(
      ffmpegPath,
      ['-i', outMp4, '-af', 'volumedetect', '-vn', '-f', 'null', process.platform === 'win32' ? 'NUL' : '/dev/null'],
      { encoding: 'utf8' }
    );
    const audioVolSummary = `${volRes.stdout || ''}\n${volRes.stderr || ''}`;
    const meanMatch = audioVolSummary.match(/mean_volume:\s*([-\d.]+)\s*dB/);
    const maxMatch = audioVolSummary.match(/max_volume:\s*([-\d.]+)\s*dB/);

    const report = {
      brief,
      script: editableScript,
      unsupportedNotice,
      voiceUsed: {
        voiceId: ttsJson.voiceId,
        voiceName: ttsJson.voiceName,
        modelId: ttsJson.modelId,
        characters: ttsJson.characters,
      },
      suggestedVoices: (prepJson.suggestedVoices || []).map((v: any) => ({
        voiceId: v.voiceId,
        name: v.displayNameAr,
        accent: v.accent,
        fitReasonAr: v.fitReasonAr,
      })),
      totalArabicVoicesAvailable: (prepJson.allArabicVoices || []).length,
      estimatedCostBefore: estimatedBeforeText,
      actualCostAfter: actualCostText,
      auditText,
      sttCallCount,
      timingSource: ttsJson.timingSource,
      savedSttLatencyMs: ttsJson.savedSttLatencyMs,
      savedSttCostUsd: ttsJson.savedSttCostUsd,
      savedSttCredits: ttsJson.savedSttCredits,
      stockApiCalls: stockMediaResponses.length,
      consecutiveDuplicateFramingWarning: auditText.includes('share nearly identical framing'),
      stockCount,
      stockVideoChecks,
      shotList: shotLines,
      sceneFrames,
      captionChunks,
      stockUsed: stockUsedText,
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
    console.log('=== REPORT WRITTEN TO:', path.join(OUT_DIR, 'report.json'), '===');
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
