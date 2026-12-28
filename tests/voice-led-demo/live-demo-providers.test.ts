import assert from 'node:assert';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ElevenLabsAdapter } from '@/server/adapters/ElevenLabsAdapter';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';
import { SFXMintProvider } from '@/server/providers/sfx/SFXMintProvider';
import {
  calculateVisionCostUsd,
  calculateVoiceoverCostUsd,
} from '@/lib/creation-chat/cost-accounting';

const { PNG } = require('pngjs');
const { chromium } = require('playwright-core');
const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;

const OUT_DIR =
  process.env.DEMO_LIVE_OUT_DIR ||
  path.resolve(
    'C:/Users/YOUSSEF/.gemini/antigravity/brain/e6afa019-e041-4ac9-81a9-bf4f4338d3a1/scratch/demo-surface-e2e'
  );
const LIVE_PORT = Number(process.env.DEMO_LIVE_PORT || 3119);
const BASE_URL = `http://127.0.0.1:${LIVE_PORT}`;

interface PaidCallRecord {
  step: string;
  provider: string;
  model: string;
  countLabel: string;
  costUsd: number;
  status: string;
  detail?: string;
}

function findChromiumExe(): string {
  const localAppData = process.env.LOCALAPPDATA || '';
  const pwRoot = path.join(localAppData, 'ms-playwright');
  if (localAppData && fs.existsSync(pwRoot)) {
    const dirs = fs.readdirSync(pwRoot).sort().reverse();
    for (const d of dirs) {
      if (d.startsWith('chromium-')) {
        const exe = path.join(pwRoot, d, 'chrome-win64', 'chrome.exe');
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  throw new Error('Could not find local Playwright Chromium executable');
}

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
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Timed out waiting for Next.js dev server at ${url}`);
}

async function stopChildProcess(proc: ChildProcess | null): Promise<void> {
  if (!proc?.pid) return;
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

function scanMp4FlatFrames(mp4Path: string): { frames: number; maxFlatPct: number; maxFlatFrame: string } {
  const tmpDir = path.join(os.tmpdir(), `live-demo-flat-${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });
  try {
    execFileSync(
      ffmpegPath,
      ['-y', '-i', mp4Path, '-vf', 'scale=108:192', path.join(tmpDir, 'f_%04d.png')],
      { stdio: 'pipe' }
    );
    const files = fs.readdirSync(tmpDir).sort();
    let maxFlatPct = 0;
    let maxFlatFrame = '';
    for (const f of files) {
      const png = PNG.sync.read(fs.readFileSync(path.join(tmpDir, f)));
      const counts = new Map<number, number>();
      const total = png.width * png.height;
      for (let i = 0; i < png.data.length; i += 4) {
        const k = ((png.data[i] >> 4) << 8) | ((png.data[i + 1] >> 4) << 4) | (png.data[i + 2] >> 4);
        counts.set(k, (counts.get(k) || 0) + 1);
      }
      let mc = 0;
      for (const v of counts.values()) if (v > mc) mc = v;
      const pct = (mc / Math.max(1, total)) * 100;
      if (pct > maxFlatPct) {
        maxFlatPct = pct;
        maxFlatFrame = f;
      }
    }
    return {
      frames: files.length,
      maxFlatPct: Number(maxFlatPct.toFixed(1)),
      maxFlatFrame,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function runSingleLiveProviderDemoExport() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const shotFiles = [
    path.join(OUT_DIR, 'real_shot_1_home_en.png'),
    path.join(OUT_DIR, 'real_shot_2_home_ar.png'),
    path.join(OUT_DIR, 'real_shot_3_demo_studio.png'),
  ];
  for (const sf of shotFiles) {
    assert.ok(fs.existsSync(sf), `Missing real screenshot input: ${sf}`);
  }

  const paidCalls: PaidCallRecord[] = [];
  const ARABIC_NARRATION =
    'افتح مساحة العمل في استوديو معجم فوراً. صمّم فيديوهاتك بذكاء وبأوضح نص عربي. عاين وصدّر مقاطع طولية جاهزة للنشر.';

  const reportJsonPath = path.join(OUT_DIR, 'live_provider_report.json');
  const liveAudioPath = path.join(OUT_DIR, 'elevenlabs_arabic_demo.mp3');
  const reuseSavedArtifacts =
    process.env.REUSE_LIVE_ARTIFACTS === '1' &&
    fs.existsSync(reportJsonPath) &&
    fs.existsSync(liveAudioPath);

  let arabicVoice: any;
  let exactAudioDur = 0;
  let visionByFilename: Record<string, any> = {};
  let sfxMeta: { url?: string; name?: string; status: string } = { status: 'Not queried' };
  let totalCostUsd = 0;

  if (reuseSavedArtifacts) {
    console.log('=== REUSING SAVED SINGLE-RUN LIVE PROVIDER OUTPUTS (ZERO EXTRA PAID CALLS) ===');
    const saved = JSON.parse(fs.readFileSync(reportJsonPath, 'utf8'));
    arabicVoice = saved.arabicVoice;
    exactAudioDur = Number(saved.exactAudioDur || 0);
    visionByFilename = saved.visionByFilename || {};
    sfxMeta = saved.sfxMeta || sfxMeta;
    totalCostUsd = Number(saved.totalCostUsd || 0);
    paidCalls.push(...(Array.isArray(saved.paidCalls) ? saved.paidCalls : []));
    console.log(
      `  [SAVED TTS] voice="${arabicVoice?.name}" dur=${exactAudioDur.toFixed(3)}s cost=$${totalCostUsd.toFixed(6)}`
    );
  } else {
    console.log('=== LIVE SINGLE-RUN PROVIDER PIPELINE (NO RETRIES, NO STUBS) ===');

    // 1. ElevenLabs Arabic Voice Generation (per owner instruction: use ElevenLabs Arabic instead of STT)
    console.log('1. Selecting Arabic voice & generating Arabic narration via ElevenLabsAdapter (1 call)...');
    const eleven = new ElevenLabsAdapter();
    const accountVoices = await eleven.getAccountVoicesV2(50);
    assert.ok(accountVoices.length > 0, 'Expected at least one enrolled voice in ElevenLabs account');
    arabicVoice =
      accountVoices.find((v) =>
        /arabic|egypt|ar\b|عرب/i.test(
          `${v.name} ${v.labels?.language || ''} ${v.labels?.accent || ''} ${JSON.stringify(v.verifiedLanguages || [])}`
        )
      ) || accountVoices[0];

    const ttsBuffer = await eleven.generateSpeech({
      text: ARABIC_NARRATION,
      voiceId: arabicVoice.voiceId,
      voiceName: arabicVoice.name,
      modelId: 'eleven_multilingual_v2',
      languageCode: 'ar',
      allowAutoEnroll: false,
      explicitSelection: true,
    });

    fs.writeFileSync(liveAudioPath, ttsBuffer);
    const audioProbe = runFfprobeJson(liveAudioPath);
    exactAudioDur = Number(audioProbe.format?.duration || 0);
    const ttsCostUsd = calculateVoiceoverCostUsd(ARABIC_NARRATION.length);
    paidCalls.push({
      step: 'TTS (ElevenLabs Arabic)',
      provider: 'elevenlabs',
      model: 'eleven_multilingual_v2',
      countLabel: `${ARABIC_NARRATION.length} chars (${arabicVoice.name} / ${arabicVoice.voiceId})`,
      costUsd: ttsCostUsd,
      status: 'ok',
      detail: `duration=${exactAudioDur.toFixed(3)}s`,
    });
    console.log(
      `  [TTS] voice="${arabicVoice.name}" chars=${ARABIC_NARRATION.length} dur=${exactAudioDur.toFixed(3)}s cost=$${ttsCostUsd.toFixed(6)}`
    );

    // 2. DeepInfra Vision (1 call per screenshot, zero retry loops)
    console.log('2. Running DeepInfraVisionProvider (google/gemma-4-31B-it) once per screenshot...');
    const visionProvider = new DeepInfraVisionProvider();
    let prevPromptTok = 0;
    let prevCompletionTok = 0;

    for (const shotPath of shotFiles) {
      const fileName = path.basename(shotPath);
      const dataUri = `data:image/png;base64,${fs.readFileSync(shotPath).toString('base64')}`;
      try {
        const analysis = await visionProvider.analyzeImage({
          imageData: dataUri,
          assetName: fileName,
          userRole: 'ui_screenshot',
          aspectRatio: '9:16',
          scriptContext: ARABIC_NARRATION,
        });
        const stats = visionProvider.getUsageStats();
        const dIn = Math.max(0, stats.promptTokens - prevPromptTok);
        const dOut = Math.max(0, stats.completionTokens - prevCompletionTok);
        prevPromptTok = stats.promptTokens;
        prevCompletionTok = stats.completionTokens;
        const callCost = calculateVisionCostUsd(dIn, dOut);

        visionByFilename[fileName] = {
          analysis,
          usage: {
            provider: 'deepinfra',
            model: analysis.modelUsed || 'google/gemma-4-31B-it',
            promptTokens: dIn,
            completionTokens: dOut,
            totalTokens: dIn + dOut,
            costUsd: callCost,
          },
        };
        paidCalls.push({
          step: `Vision (${fileName})`,
          provider: 'deepinfra',
          model: analysis.modelUsed || 'google/gemma-4-31B-it',
          countLabel: `${dIn} in / ${dOut} out (${dIn + dOut} tok)`,
          costUsd: callCost,
          status: 'ok',
          detail: `regions=${analysis.regions?.length || 0}, focus=${JSON.stringify(analysis.suggestedFocusRegion || null)}`,
        });
        console.log(
          `  [VISION] ${fileName}: regions=${analysis.regions?.length || 0} tokens=${dIn + dOut} cost=$${callCost.toFixed(6)}`
        );
      } catch (err: any) {
        const msg = String(err?.message || err);
        paidCalls.push({
          step: `Vision (${fileName})`,
          provider: 'deepinfra',
          model: 'google/gemma-4-31B-it',
          countLabel: '0 tok',
          costUsd: 0,
          status: 'fallback_deterministic',
          detail: msg,
        });
        console.warn(`  [VISION FALLBACK] ${fileName}: ${msg}`);
      }
    }

    // 3. SFX (SFXMintProvider single query, zero retry loops)
    console.log('3. Querying SFXMintProvider (1 query, no retry loop)...');
    const sfxProvider = new SFXMintProvider();
    const sfxRes = await sfxProvider.searchWithMeta({
      queries: ['whoosh'],
      targetDuration: 0.6,
      format: 'mp3',
      limit: 3,
    });
    const topSfx = sfxRes.candidates[0];
    if (topSfx) {
      sfxMeta = {
        url: topSfx.previewUrl || topSfx.downloadUrl,
        name: topSfx.title,
        status: `SFXMint: ${topSfx.title} (${sfxRes.candidates.length} candidates)`,
      };
    } else {
      sfxMeta = {
        status: `SFXMint skipped (${sfxRes.errorMessage || (sfxRes.rateLimited ? 'HTTP 429' : '0 candidates')})`,
      };
    }
    paidCalls.push({
      step: 'SFX Search',
      provider: 'sfxmint',
      model: 'sfxmint-v1',
      countLabel: `1 query (${sfxRes.candidates.length} candidates)`,
      costUsd: 0,
      status: topSfx ? 'ok' : 'skipped',
      detail: sfxMeta.status,
    });
    console.log(`  [SFX] ${sfxMeta.status}`);

    totalCostUsd = paidCalls.reduce((sum, c) => sum + c.costUsd, 0);
    fs.writeFileSync(
      reportJsonPath,
      JSON.stringify({ arabicNarration: ARABIC_NARRATION, arabicVoice, exactAudioDur, sfxMeta, visionByFilename, paidCalls, totalCostUsd }, null, 2)
    );
  }

  // 4. Launch Next.js & Playwright -> Upload Real Audio + Real Screenshots + Vision Regions -> Export MP4
  console.log('4. Launching Next.js & Chromium for WebCodecs export via /en/demo...');
  const nextBin = path.resolve(__dirname, '../../node_modules/next/dist/bin/next');
  const nextProc = spawn(
    process.execPath,
    [nextBin, 'dev', '-p', String(LIVE_PORT), '-H', '127.0.0.1'],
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

  let browser: any = null;
  try {
    await waitForNextReady(`${BASE_URL}/en/demo`);
    const executablePath = findChromiumExe();
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    });
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    const page = await context.newPage();
    page.setDefaultTimeout(240_000);
    page.on('console', (msg: any) => {
      if (msg.type() === 'error' || /webcodecs|export|sfx|asset-proxy|blank/i.test(msg.text())) {
        console.log(`  [BROWSER ${msg.type()}] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err: any) => {
      console.error(`  [BROWSER PAGEERROR] ${err?.message || err}`);
    });

    await page.addInitScript(
      ({ visionMap, sfxInfo }: { visionMap: any; sfxInfo: any }) => {
        (window as any).__MUEJAM_DEMO_VISION_RESULTS__ = visionMap;
        (window as any).__MUEJAM_DEMO_SFX__ = sfxInfo;
      },
      { visionMap: visionByFilename, sfxInfo: sfxMeta }
    );

    await page.goto(`${BASE_URL}/en/demo`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="voice-led-demo-workspace"]');
    await page.locator('[data-testid="demo-mode-advanced"]').click();
    await page.waitForSelector('[data-testid="demo-script-input"]');

    await page.locator('[data-testid="demo-audio-input"]').setInputFiles(liveAudioPath);
    await page.waitForSelector('[data-testid="demo-audio-duration"]');
    await page.locator('[data-testid="demo-script-input"]').fill(ARABIC_NARRATION);
    await page.waitForSelector('[data-testid="demo-segments-list"]');

    await page.locator('[data-testid="demo-screenshots-input"]').setInputFiles(shotFiles);
    await page.waitForSelector('[data-testid="demo-shot-card-2"]');
    await page.waitForSelector('[data-testid="demo-shot-metrics"]');

    const dedupeEl = page.locator('[data-testid="demo-dedupe-banner"]');
    if (await dedupeEl.count()) {
      console.log('  [DEDUPE BANNER]\n    ' + (await dedupeEl.innerText()).replace(/\n/g, ' | '));
    }
    const dropEl = page.locator('[data-testid="demo-unreadable-dropped-banner"]');
    if (await dropEl.count()) {
      console.log('  [DROPPED UNREADABLE]\n    ' + (await dropEl.innerText()).replace(/\n/g, ' | '));
    }
    const metricsSummary = await page.locator('[data-testid="demo-shot-metrics"]').innerText();
    console.log('  [LIVE SHOT METRICS]\n' + metricsSummary.split('\n').map((l: string) => `    ${l}`).join('\n'));

    const auditText = await page.locator('[data-testid="demo-audit-status"]').innerText();
    console.log('  [PRE-EXPORT AUDIT]\n    ' + auditText.replace(/\n/g, ' | '));
    assert.ok(auditText.includes('Pre-Export Crop Audit Passed'), `Audit blocked: ${auditText}`);

    await page.locator('[data-testid="demo-export-btn"]').click();
    await page.waitForSelector('[data-testid="demo-download-link"], [data-testid="demo-export-error"]', {
      timeout: 240_000,
    });
    if (await page.locator('[data-testid="demo-export-error"]').count()) {
      const errMsg = await page.locator('[data-testid="demo-export-error"]').innerText();
      throw new Error(`Studio /demo WebCodecs export failed cleanly in UI: ${errMsg}`);
    }

    const outMp4 = path.join(OUT_DIR, 'demo_surface_real_3shots_9_16.mp4');
    await exportBlobFromDownloadLink(page, '[data-testid="demo-download-link"]', outMp4);

    const mp4Probe = runFfprobeJson(outMp4);
    const vStream = (mp4Probe.streams || []).find((s: any) => s.codec_type === 'video');
    const aStream = (mp4Probe.streams || []).find((s: any) => s.codec_type === 'audio');
    const mp4Dur = Number(mp4Probe.format?.duration || 0);
    const flatScan = scanMp4FlatFrames(outMp4);

    assert.strictEqual(Number(vStream.width), 1080);
    assert.strictEqual(Number(vStream.height), 1920);
    assert.ok(aStream, 'Live MP4 must contain AAC audio track');
    assert.ok(mp4Dur >= exactAudioDur - 0.015, `MP4 (${mp4Dur}s) shorter than audio (${exactAudioDur}s)`);
    assert.ok(flatScan.maxFlatPct <= 95, `Blank/flat frame detected: ${JSON.stringify(flatScan)}`);

    // Extract visual frames across shots
    extractFramePng(outMp4, 0.8, path.join(OUT_DIR, 'live_s1.png'));
    extractFramePng(outMp4, Math.min(mp4Dur - 0.4, exactAudioDur * 0.5), path.join(OUT_DIR, 'live_s2.png'));
    extractFramePng(outMp4, Math.max(0.5, mp4Dur - 0.4), path.join(OUT_DIR, 'live_s3.png'));

    console.log('=== LIVE EXPORT COMPLETE ===');
    console.log({
      outMp4,
      audioDurSec: Number(exactAudioDur.toFixed(3)),
      mp4DurSec: Number(mp4Dur.toFixed(3)),
      videoStreamDurSec: Number(Number(vStream.duration || 0).toFixed(3)),
      audioStreamDurSec: Number(Number(aStream?.duration || 0).toFixed(3)),
      frames: flatScan.frames,
      maxFlatPct: flatScan.maxFlatPct,
      totalCostUsd: Number(totalCostUsd.toFixed(6)),
    });
  } finally {
    if (browser) await browser.close();
    await stopChildProcess(nextProc);
  }
}

runSingleLiveProviderDemoExport()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('LIVE DEMO PROVIDER RUN FAILED:', err);
    process.exit(1);
  });
