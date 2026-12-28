import assert from 'node:assert';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ElevenLabsAdapter } from '@/server/adapters/ElevenLabsAdapter';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';
import { PixabayProvider } from '@/server/providers/stock/PixabayProvider';
import { AssetRankingEngine } from '@/server/ai/editing/search/AssetRankingEngine';
import { SFXMintProvider } from '@/server/providers/sfx/SFXMintProvider';
import {
  calculateVisionCostUsd,
  calculateVoiceoverCostUsd,
} from '@/lib/creation-chat/cost-accounting';
import {
  buildStockQueriesForSentence,
  evaluateStockCandidateSafety,
  toDemoStockCandidateRef,
} from '@/lib/voice-led-demo/stock-safety';
import { resolveVoiceLedMasterSegments } from '@/lib/voice-led-demo/transcript-timing';
import type { DemoStockCandidateRef } from '@/lib/voice-led-demo/types';

const { PNG } = require('pngjs');
const { chromium } = require('playwright-core');
const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;

const PREV_E2E_DIR = path.resolve(
  'C:/Users/YOUSSEF/.gemini/antigravity/brain/e6afa019-e041-4ac9-81a9-bf4f4338d3a1/scratch/demo-surface-e2e'
);
const OUT_DIR =
  process.env.DEMO_30S_OUT_DIR ||
  path.resolve(
    'C:/Users/YOUSSEF/.gemini/antigravity/brain/e6afa019-e041-4ac9-81a9-bf4f4338d3a1/scratch/demo-30s-acceptance'
  );
const LIVE_PORT = Number(process.env.DEMO_30S_PORT || 3121);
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

function scanMp4FlatFrames(mp4Path: string): { frames: number; maxFlatPct: number } {
  const yuvBuf = execFileSync(
    ffmpegPath,
    [
      '-i',
      mp4Path,
      '-vf',
      'scale=135:240,format=gray',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      'pipe:1',
    ],
    { maxBuffer: 128 * 1024 * 1024 }
  );
  const frameSize = 135 * 240;
  const numFrames = Math.floor(yuvBuf.length / frameSize);
  let maxFlatPct = 0;

  for (let f = 0; f < numFrames; f++) {
    const offset = f * frameSize;
    const hist = new Uint32Array(128);
    for (let i = 0; i < frameSize; i++) {
      hist[yuvBuf[offset + i] >> 1]++;
    }
    let topBin = 0;
    for (let b = 0; b < 128; b++) {
      if (hist[b] > topBin) topBin = hist[b];
    }
    const flatPct = (topBin / frameSize) * 100;
    if (flatPct > maxFlatPct) maxFlatPct = flatPct;
  }

  return { frames: numFrames, maxFlatPct: Number(maxFlatPct.toFixed(1)) };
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
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    page.locator(linkSelector).click(),
  ]);
  await download.saveAs(outPath);
}

async function run30sDemoStockAcceptance() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const screenshotPath = path.join(PREV_E2E_DIR, 'real_shot_1_home_en.png');
  assert.ok(fs.existsSync(screenshotPath), `Missing real screenshot: ${screenshotPath}`);

  const prevReportPath = path.join(PREV_E2E_DIR, 'live_provider_report.json');
  assert.ok(fs.existsSync(prevReportPath), `Missing prior Vision report: ${prevReportPath}`);
  const prevReport = JSON.parse(fs.readFileSync(prevReportPath, 'utf8'));
  const visionByFilename: Record<string, any> = {
    'real_shot_1_home_en.png': prevReport.visionByFilename['real_shot_1_home_en.png'],
  };

  // ~30 second 6-sentence Arabic product story (no retries, single TTS run)
  const ARABIC_30S_NARRATION =
    'هل تبحث عن طريقة احترافية لتحويل أفكارك إلى فيديوهات تسويقية مذهلة في دقائق معدودة؟ مرحباً بك في استوديو معجم، المساحة الذكية المتكاملة لصناعة المحتوى المرئي من فكرة بسيطة إلى إعلان جاهز للنشر. من خلال شاشة واحدة واضحة، يمكنك كتابة النص وإدارة المشاهد وضبط التوقيت بدقة عالية تتزامن مع كل كلمة. كما نوفر لك لقطات ومؤثرات بصرية وصوتية مجانية وآمنة بالكامل لتعزيز قصتك البصرية دون تعقيد أو تكلفة إضافية. صمّم فيديوهاتك الطولية بأوضح خط عربي وأعلى جودة عرض احترافية مناسبة لجميع منصات التواصل الاجتماعي. ابدأ الآن مع استوديو معجم وحوّل أفكارك فوراً إلى مقاطع فيديو احترافية جاهزة للنشر.';

  const reportJsonPath = path.join(OUT_DIR, 'live_30s_report.json');
  const liveAudioPath = path.join(OUT_DIR, 'elevenlabs_30s_arabic.mp3');
  const reuseSaved =
    process.env.REUSE_30S_ARTIFACTS === '1' &&
    fs.existsSync(reportJsonPath) &&
    fs.existsSync(liveAudioPath);

  const paidCalls: PaidCallRecord[] = [];
  let exactAudioDur = 0;
  let arabicVoice: any;
  let stockPoolBySegment: Record<
    number,
    { video?: DemoStockCandidateRef; image?: DemoStockCandidateRef }
  > = {};
  let sfxMeta: { url?: string; name?: string; status: string } = { status: 'Procedural CC0' };
  let totalCostUsd = 0;

  if (reuseSaved) {
    console.log('=== REUSING SAVED 30S ACCEPTANCE ARTIFACTS (ZERO EXTRA PAID CALLS) ===');
    const saved = JSON.parse(fs.readFileSync(reportJsonPath, 'utf8'));
    arabicVoice = saved.arabicVoice;
    exactAudioDur = Number(saved.exactAudioDur || 0);
    stockPoolBySegment = saved.stockPoolBySegment || {};
    sfxMeta = saved.sfxMeta || sfxMeta;
    totalCostUsd = Number(saved.totalCostUsd || 0);
    paidCalls.push(...(saved.paidCalls || []));
  } else {
    console.log('=== 30S 1-SHOT + PIXABAY STOCK ACCEPTANCE RUN (SINGLE PROVIDER EXECUTION) ===');

    // 1. ElevenLabs ~30s Arabic Narration (1 call)
    console.log('1. Generating ~30s Arabic voiceover via ElevenLabsAdapter...');
    const eleven = new ElevenLabsAdapter();
    const accountVoices = await eleven.getAccountVoicesV2(50);
    arabicVoice =
      accountVoices.find((v) =>
        /arabic|egypt|ar\b|عرب/i.test(
          `${v.name} ${v.labels?.language || ''} ${v.labels?.accent || ''} ${JSON.stringify(v.verifiedLanguages || [])}`
        )
      ) || accountVoices[0];

    const ttsBuffer = await eleven.generateSpeech({
      text: ARABIC_30S_NARRATION,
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
    const ttsCost = calculateVoiceoverCostUsd(ARABIC_30S_NARRATION.length);
    paidCalls.push({
      step: 'TTS (ElevenLabs Arabic ~30s)',
      provider: 'elevenlabs',
      model: 'eleven_multilingual_v2',
      countLabel: `${ARABIC_30S_NARRATION.length} chars (${arabicVoice.name})`,
      costUsd: ttsCost,
      status: 'ok',
      detail: `duration=${exactAudioDur.toFixed(3)}s`,
    });
    console.log(`  [TTS] chars=${ARABIC_30S_NARRATION.length} dur=${exactAudioDur.toFixed(3)}s cost=$${ttsCost.toFixed(6)}`);

    // 2. Real Pixabay stock search + DeepInfra Vision safety verification for eligible roles (opener, accent, end_card)
    console.log('2. Searching Pixabay stock (videos first, then images) & verifying safety via DeepInfra Vision...');
    const segments = resolveVoiceLedMasterSegments({
      audioDurationSec: exactAudioDur,
      scriptText: ARABIC_30S_NARRATION,
      shotCount: 1,
    });
    assert.ok(segments.length >= 5, `Expected >= 5 segments in 30s script, got ${segments.length}`);

    const pixabay = new PixabayProvider();
    assert.ok(Boolean(process.env.PIXABAY_API_KEY?.trim()), 'PIXABAY_API_KEY required for real stock run');
    const vision = new DeepInfraVisionProvider();
    const usedVideoIds = new Set<string>();
    const usedImageIds = new Set<string>();
    const eligibleIndices = [0, Math.floor(segments.length * 0.66), segments.length - 1];

    let prevPromptTok = 0;
    let prevCompTok = 0;
    for (const segIdx of eligibleIndices) {
      const seg = segments[segIdx];
      const role = segIdx === 0 ? 'opener' : segIdx === segments.length - 1 ? 'end_card' : 'accent';
      const queries = buildStockQueriesForSentence({ sentenceText: seg.text, role });

      const findVerified = async (
        mediaType: 'video' | 'image',
        usedSet: Set<string>
      ): Promise<DemoStockCandidateRef | undefined> => {
        const pool: any[] = [];
        for (const q of queries) {
          const hits =
            mediaType === 'video'
              ? await pixabay.searchVideos({ query: q, orientation: 'all', perPage: 8 })
              : await pixabay.searchImages({ query: q, orientation: 'all', perPage: 8 });
          for (const h of hits) {
            if (!pool.some((p) => p.id === h.id)) pool.push(h);
          }
          if (pool.length >= 8) break;
        }
        const ranked = AssetRankingEngine.rankCandidates(
          pool,
          {
            intent: `${role} visual: ${seg.text}`,
            searchQueries: queries,
            targetDuration: Math.min(5.8, seg.endSec - seg.startSec),
            targetAspectRatio: '9:16',
            previouslyUsedAssetIds: Array.from(usedSet),
          },
          '9:16'
        ).sort((a, b) => {
          const aUsed = usedSet.has(a.item.id) ? 1 : 0;
          const bUsed = usedSet.has(b.item.id) ? 1 : 0;
          if (aUsed !== bUsed) return aUsed - bUsed;
          if (mediaType === 'video') {
            const aShort = (a.item.duration || 99) <= 6 ? 0 : 1;
            const bShort = (b.item.duration || 99) <= 6 ? 0 : 1;
            if (aShort !== bShort) return aShort - bShort;
          }
          return b.score - a.score;
        });

        for (const cand of ranked.slice(0, 4)) {
          const tagCheck = evaluateStockCandidateSafety({
            provider: cand.item.provider,
            title: cand.item.title,
            tags: cand.item.tags,
            sourcePageUrl: cand.item.sourcePageUrl,
            downloadUrl: cand.item.downloadUrl,
          });
          if (!tagCheck.safe || !cand.item.thumbnailUrl) continue;

          try {
            const rubric = await vision.auditCandidateImageRelevance({
              imageUrl: cand.item.thumbnailUrl,
              scenePurpose: `Commercial background (${role}) — verify NO identifiable faces, NO third-party logos, and NO fake product UI features.`,
              brandContext: 'Product demo supporting backdrop',
              forbiddenTerms: ['IDENTIFIABLE FACE', 'LOGO', 'WATERMARK', 'ADOBE', 'CAPCUT', 'MOCKUP'],
            });
            const reasonLc = `${rubric.reason} ${(rubric.detectedText || []).join(' ')}`.toLowerCase();
            const safe = Boolean(
              rubric.relevant &&
                !rubric.looksLikeFakeUi &&
                !/\b(face|portrait|competitor|logo|watermark|trademark)\b/i.test(reasonLc)
            );
            if (!safe) continue;
            usedSet.add(cand.item.id);
            return toDemoStockCandidateRef({
              id: cand.item.id,
              mediaType,
              title: cand.item.title,
              tags: cand.item.tags,
              previewUrl: cand.item.previewUrl,
              thumbnailUrl: cand.item.thumbnailUrl,
              downloadUrl: cand.item.downloadUrl,
              sourcePageUrl: cand.item.sourcePageUrl,
              durationSec: cand.item.duration,
              width: cand.item.width,
              height: cand.item.height,
              aspectRatio: cand.item.aspectRatio,
              safetyApproved: true,
              safetyReason: rubric.reason,
              safetyMethod: 'vision_rubric',
            });
          } catch {}
        }
        return undefined;
      };

      const vid = await findVerified('video', usedVideoIds);
      const img = await findVerified('image', usedImageIds);
      stockPoolBySegment[segIdx] = {
        ...(vid ? { video: vid } : {}),
        ...(img ? { image: img } : {}),
      };
      console.log(
        `  [PIXABAY seg=${segIdx + 1} (${role})] video=${vid ? `${vid.title} (${vid.durationSec}s)` : 'none'} | image=${img ? img.title : 'none'}`
      );
    }

    const vStats = vision.getUsageStats();
    const dIn = Math.max(0, vStats.promptTokens - prevPromptTok);
    const dOut = Math.max(0, vStats.completionTokens - prevCompTok);
    const visionCost = calculateVisionCostUsd(dIn, dOut);
    paidCalls.push({
      step: 'Pixabay Stock + DeepInfra Vision Safety',
      provider: 'pixabay+deepinfra',
      model: 'google/gemma-4-31B-it',
      countLabel: `${vStats.calls} calls (${dIn} in / ${dOut} out)`,
      costUsd: visionCost,
      status: 'ok',
      detail: `${Object.keys(stockPoolBySegment).length} stock slots verified`,
    });

    // 3. Single SFXMint query
    const sfxProvider = new SFXMintProvider();
    const sfxRes = await sfxProvider.searchWithMeta({
      queries: ['whoosh'],
      targetDuration: 0.4,
      format: 'mp3',
      limit: 2,
    });
    sfxMeta = {
      status: sfxRes.candidates[0]
        ? `SFXMint (${sfxRes.candidates[0].title}) / Procedural CC0 fallback ready`
        : `SFXMint skipped (${sfxRes.errorMessage || 'HTTP 429'}); Procedural CC0 SFX active`,
    };
    paidCalls.push({
      step: 'SFX Search',
      provider: 'sfxmint',
      model: 'sfxmint-v1',
      countLabel: `1 query (${sfxRes.candidates.length} candidates)`,
      costUsd: 0,
      status: sfxRes.candidates.length > 0 ? 'ok' : 'fallback',
      detail: sfxMeta.status,
    });

    totalCostUsd = paidCalls.reduce((sum, c) => sum + c.costUsd, 0);
    fs.writeFileSync(
      reportJsonPath,
      JSON.stringify(
        {
          narration: ARABIC_30S_NARRATION,
          arabicVoice,
          exactAudioDur,
          stockPoolBySegment,
          sfxMeta,
          paidCalls,
          totalCostUsd,
        },
        null,
        2
      )
    );
  }

  assert.ok(
    Object.values(stockPoolBySegment).some((s) => Boolean(s.video)),
    'At least one verified Pixabay video clip is required for the 30s acceptance run'
  );

  // 4. Launch Next.js & Playwright -> Upload ~30s Real Audio + 1 Real Screenshot + Stock Fill ON -> Export MP4
  console.log('4. Launching Next.js & Chromium for full ~30s /en/demo WebCodecs MP4 export...');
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
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    page.on('console', (msg: any) => {
      if (msg.type() === 'error' || /Encoding progress|ALL FRAMES RENDERED|COMPLETE|asset-proxy|WebGPUCompositor/i.test(msg.text())) {
        console.log(`  [BROWSER ${msg.type()}] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err: any) => {
      console.error(`  [BROWSER PAGEERROR] ${err?.message || err}`);
    });
    page.on('response', (res: any) => {
      if (res.status() >= 400) {
        console.log(`  [HTTP ${res.status()}] ${res.url()}`);
      }
    });

    await page.addInitScript(
      ({ visionMap, stockMap, sfxInfo }: { visionMap: any; stockMap: any; sfxInfo: any }) => {
        (window as any).__MUEJAM_DEMO_VISION_RESULTS__ = visionMap;
        (window as any).__MUEJAM_DEMO_STOCK_RESULTS__ = stockMap;
        (window as any).__MUEJAM_DEMO_SFX__ = sfxInfo;
      },
      { visionMap: visionByFilename, stockMap: stockPoolBySegment, sfxInfo: sfxMeta }
    );

    console.log('  [PW] Opening /en/demo...');
    await page.goto(`${BASE_URL}/en/demo`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="voice-led-demo-workspace"]');
    await page.locator('[data-testid="demo-mode-advanced"]').click();
    await page.waitForSelector('[data-testid="demo-script-input"]');

    // Confirm Allow stock fill is ON by default
    const allowStockChecked = await page.locator('[data-testid="demo-allow-stock-fill"]').isChecked();
    assert.strictEqual(allowStockChecked, true, 'Allow stock fill toggle must be ON by default');

    console.log('  [PW] Uploading ~30s MP3 + Arabic narration...');
    await page.locator('[data-testid="demo-audio-input"]').setInputFiles(liveAudioPath);
    await page.waitForSelector('[data-testid="demo-audio-duration"]');
    await page.locator('[data-testid="demo-script-input"]').fill(ARABIC_30S_NARRATION);
    await page.waitForSelector('[data-testid="demo-segments-list"]');

    console.log('  [PW] Uploading 1 real screenshot...');
    await page.locator('[data-testid="demo-screenshots-input"]').setInputFiles([screenshotPath]);
    await page.waitForSelector('[data-testid="demo-shot-card-0"]');
    await page.waitForSelector('[data-testid="demo-shot-metrics"]');
    await page.waitForSelector('[data-testid="demo-stock-used-list"]');

    // Verify Per-Shot Source Picker exists on shot slots
    assert.ok(
      (await page.locator('[data-testid="demo-shot-slot-0-source"]').count()) > 0,
      'Per-shot source picker must render on shot rows'
    );

    const shotReportText = await page.locator('[data-testid="demo-shot-metrics"]').innerText();
    console.log('  [30S SHOT REPORT]\n' + shotReportText.split('\n').map((l: string) => `    ${l}`).join('\n'));
    const stockListText = await page.locator('[data-testid="demo-stock-used-list"]').innerText();
    console.log('  [30S PIXABAY STOCK USED]\n' + stockListText.split('\n').map((l: string) => `    ${l}`).join('\n'));

    // Assert NO two consecutive shots share identical Block + source
    const reportLines = shotReportText.split('\n').map((l: string) => l.trim()).filter(Boolean);
    for (let i = 1; i < reportLines.length; i++) {
      const mPrev = reportLines[i - 1].match(/\|\s*(Screenshot:[^|]+|Pixabay [^|]+)\s*\|.*Block:\s*([^|]+)/);
      const mCur = reportLines[i].match(/\|\s*(Screenshot:[^|]+|Pixabay [^|]+)\s*\|.*Block:\s*([^|]+)/);
      if (mPrev && mCur) {
        assert.notStrictEqual(
          `${mPrev[1].trim()}::${mPrev[2].trim()}`,
          `${mCur[1].trim()}::${mCur[2].trim()}`,
          `Consecutive shots S${i} and S${i + 1} must not have identical framing`
        );
      }
    }

    const auditText = await page.locator('[data-testid="demo-audit-status"]').innerText();
    assert.ok(auditText.includes('Pre-Export Crop Audit Passed'), `Audit blocked: ${auditText}`);

    await page.locator('[data-testid="demo-export-btn"]').click();
    await page.waitForSelector('[data-testid="demo-download-link"], [data-testid="demo-export-error"]', {
      timeout: 600_000,
    });
    if (await page.locator('[data-testid="demo-export-error"]').count()) {
      const errMsg = await page.locator('[data-testid="demo-export-error"]').innerText();
      throw new Error(`30s /demo WebCodecs export failed in UI: ${errMsg}`);
    }

    const outMp4 = path.join(OUT_DIR, 'demo_30s_1shot_stock_9_16.mp4');
    await exportBlobFromDownloadLink(page, '[data-testid="demo-download-link"]', outMp4);

    const mp4Probe = runFfprobeJson(outMp4);
    const vStream = (mp4Probe.streams || []).find((s: any) => s.codec_type === 'video');
    const aStream = (mp4Probe.streams || []).find((s: any) => s.codec_type === 'audio');
    const mp4Dur = Number(mp4Probe.format?.duration || 0);
    const flatScan = scanMp4FlatFrames(outMp4);

    assert.strictEqual(Number(vStream.width), 1080);
    assert.strictEqual(Number(vStream.height), 1920);
    assert.ok(aStream, 'Exported 30s MP4 must contain AAC audio track');
    assert.ok(mp4Dur >= exactAudioDur - 0.02, `MP4 (${mp4Dur}s) shorter than ~30s audio (${exactAudioDur}s)`);
    assert.ok(flatScan.maxFlatPct <= 95, `Blank/flat frame detected: ${JSON.stringify(flatScan)}`);

    // Extract frames across all 6 shots (midpoint of each segment interval)
    const totalSegs = reportLines.length;
    for (let s = 0; s < totalSegs; s++) {
      const m = reportLines[s].match(/\[([0-9.]+)s→([0-9.]+)s\]/);
      if (m) {
        const mid = (Number(m[1]) + Number(m[2])) / 2;
        extractFramePng(outMp4, mid, path.join(OUT_DIR, `shot30_s${s + 1}.png`));
      }
    }

    console.log('=== 30S ACCEPTANCE EXPORT COMPLETE ===');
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

run30sDemoStockAcceptance()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('30S DEMO STOCK ACCEPTANCE FAILED:', err);
    process.exit(1);
  });
