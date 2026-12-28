import assert from 'node:assert';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PROMPT_FIRST_SCRIPT_DELIMITER,
  calculateDeepSeekCostUsdFromUsage,
  computeScriptWordBudgetForLength,
  detectBriefLanguageAndTone,
  estimatePromptFirstCost,
  parsePromptFirstScriptCompletion,
  rankArabicVoicesForBrief,
} from '@/lib/voice-led-demo/prompt-first';
import {
  PROMPT_FIRST_INITIAL_MAX_TOKENS,
  PROMPT_FIRST_RETRY_MAX_TOKENS,
  buildPromptFirstScriptMessages,
  generatePromptFirstScriptWithRetry,
} from '@/server/voice-led-demo/prompt-first-script';

const { launchOfflineLabBrowser } = require(
  path.resolve(__dirname, '../../scripts/video-lab/browser-launcher.js')
);
const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;

const OUT_DIR = path.join(os.tmpdir(), 'muejam-prompt-first-offline-e2e');
const PORT = Number(process.env.PROMPT_FIRST_OFFLINE_PORT || 3117);
const BASE_URL = `http://127.0.0.1:${PORT}`;

function runFfprobeJson(filePath: string): any {
  return JSON.parse(
    execFileSync(
      ffprobePath,
      ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath],
      { encoding: 'utf8' }
    )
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
  console.log('=== Running Prompt-First Mode Offline & Browser E2E Verification ===');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Pure offline unit verification
  const arBudget = computeScriptWordBudgetForLength(30, 'ar');
  assert.ok(arBudget.minWords >= 50 && arBudget.maxWords <= 85);
  assert.strictEqual(arBudget.targetSentences, 6);

  const detectedAr = detectBriefLanguageAndTone('إعلان سريع ومصري لاستعراض لوحة التحكم');
  assert.strictEqual(detectedAr.language, 'ar');

  const rankedEg = rankArabicVoicesForBrief({
    brief: 'إعلان مصري حماسي وتلقائي لمنتج رقمي',
    tone: 'commercial_energetic',
    language: 'ar',
  });
  assert.strictEqual(rankedEg.suggestedVoices.length, 3, 'Must suggest exactly 3 voices');
  assert.ok(rankedEg.allArabicVoices.length >= 10, 'Must expose full Egyptian + curated Arabic voice catalog');
  assert.strictEqual(rankedEg.suggestedVoices[0].accent, 'egyptian', 'Egyptian brief must prioritize Egyptian Arabic voice #1');

  const estWithTts = estimatePromptFirstCost({
    screenshotCount: 2,
    targetLengthSec: 30,
    hasCustomAudio: false,
    allowStockFill: true,
  });
  const estCustomAudio = estimatePromptFirstCost({
    screenshotCount: 2,
    targetLengthSec: 30,
    hasCustomAudio: true,
    allowStockFill: true,
  });
  assert.ok(estWithTts.ttsUsd > 0 && estWithTts.totalEstimatedUsd > estCustomAudio.totalEstimatedUsd);
  assert.strictEqual(estCustomAudio.ttsUsd, 0, 'Custom audio must estimate $0 TTS cost');

  const dsCost = calculateDeepSeekCostUsdFromUsage({
    prompt_tokens: 2000,
    prompt_cache_hit_tokens: 1000,
    prompt_cache_miss_tokens: 1000,
    completion_tokens: 500,
  });
  assert.ok(dsCost > 0);

  // 1b. Plain-text script parser & truncated completion fallback tests
  assert.ok(PROMPT_FIRST_INITIAL_MAX_TOKENS >= 1500, 'Initial max_tokens must be >= 1500 for 60s scripts');
  assert.strictEqual(PROMPT_FIRST_RETRY_MAX_TOKENS, PROMPT_FIRST_INITIAL_MAX_TOKENS * 2);

  // Case A: Standard META + ---SCRIPT--- plain text
  const cleanParsed = parsePromptFirstScriptCompletion({
    rawContent: [
      'META: {"detectedLanguage":"ar","detectedTone":"commercial_energetic","suggestedTitle":"معجم ستوديو","sentenceCount":3,"unsupportedNotice":"لا توجد لقطة لـ Shopify."}',
      PROMPT_FIRST_SCRIPT_DELIMITER,
      'حوّل أفكارك إلى حركة مع معجم ستوديو.',
      'خطط وأنشئ وانشر محتواك من مكان واحد.',
      'ابدأ تجربتك المجانية اليوم.',
    ].join('\n'),
    finishReason: 'stop',
    heuristicLanguage: 'ar',
    heuristicTone: 'tech_saas',
    brief: 'إعلان معجم ستوديو',
  });
  assert.strictEqual(cleanParsed.degraded, false);
  assert.strictEqual(cleanParsed.parseWarning, '');
  assert.strictEqual(cleanParsed.suggestedTitle, 'معجم ستوديو');
  assert.strictEqual(cleanParsed.detectedTone, 'commercial_energetic');
  assert.strictEqual(cleanParsed.unsupportedNotice, 'لا توجد لقطة لـ Shopify.');
  assert.strictEqual(cleanParsed.sentenceCount, 3);
  assert.ok(cleanParsed.scriptText.includes('حوّل أفكارك إلى حركة'));

  // Case B: Deliberately truncated JSON mid-string (~500 chars style failure) -> usable script + warning, no throw
  const truncatedJsonRaw =
    '{"detectedLanguage":"ar","detectedTone":"tech_saas","suggestedTitle":"معجم ستوديو","unsupportedNotice":"لا تظهر ميزة الدفع.","scriptText":"حوّل أفكارك إلى حركة مع منصة معجم ستوديو.\\nخطط وأنشئ وانشر محتواك بسهولة من مكان واحد.\\nاكتشف باقات الاشتراك والرصيد الموحد';
  const truncatedJsonParsed = parsePromptFirstScriptCompletion({
    rawContent: truncatedJsonRaw,
    finishReason: 'length',
    heuristicLanguage: 'ar',
    heuristicTone: 'tech_saas',
    brief: 'إعلان معجم',
  });
  assert.strictEqual(truncatedJsonParsed.degraded, true);
  assert.ok(truncatedJsonParsed.parseWarning.length > 0, 'Must emit warning on truncated JSON completion');
  assert.strictEqual(truncatedJsonParsed.suggestedTitle, 'معجم ستوديو');
  assert.strictEqual(truncatedJsonParsed.unsupportedNotice, 'لا تظهر ميزة الدفع.');
  assert.ok(
    truncatedJsonParsed.scriptText.includes('حوّل أفكارك إلى حركة') &&
      truncatedJsonParsed.scriptText.includes('خطط وأنشئ وانشر محتواك'),
    'Truncated JSON fallback must recover usable Arabic script lines'
  );

  // Case C: Raw unformatted plain text -> accepted as editable script with warning
  const rawFallback = parsePromptFirstScriptCompletion({
    rawContent: 'اكتشف قوة معجم ستوديو.\nأنشئ فيديوهاتك بسرعة.',
    finishReason: 'stop',
    heuristicLanguage: 'ar',
    heuristicTone: 'tech_saas',
    brief: 'معجم ستوديو',
  });
  assert.strictEqual(rawFallback.degraded, true);
  assert.ok(rawFallback.parseWarning.length > 0);
  assert.ok(rawFallback.scriptText.includes('اكتشف قوة معجم ستوديو.'));

  // Case D: Retry-once with DOUBLE budget when finishReason === 'length' (never identical settings!)
  const seenCalls: Array<{ jsonMode: boolean; maxTokens?: number; deferJsonValidation?: boolean }> = [];
  const retryResult = await generatePromptFirstScriptWithRetry({
    llm: {
      generateCompletion: async () => '',
      generateCompletionWithUsage: async (_msgs, jsonMode, opts) => {
        seenCalls.push({
          jsonMode: Boolean(jsonMode),
          maxTokens: opts?.maxTokens,
          deferJsonValidation: opts?.deferJsonValidation,
        });
        if (seenCalls.length === 1) {
          return {
            content: 'META: {"detectedLanguage":"ar","detectedTone":"tech_saas","suggestedTitle":"معجم"}\n---SCRIPT---\nجملة أولى مبتورة',
            finishReason: 'length',
            usage: { prompt_tokens: 1000, completion_tokens: 2000 },
            model: 'deepseek-flash',
          };
        }
        return {
          content: 'META: {"detectedLanguage":"ar","detectedTone":"tech_saas","suggestedTitle":"معجم ستوديو","sentenceCount":2,"unsupportedNotice":""}\n---SCRIPT---\nحوّل أفكارك إلى حركة مع معجم ستوديو.\nابدأ الآن مجاناً.',
          finishReason: 'stop',
          usage: { prompt_tokens: 1000, completion_tokens: 450 },
          model: 'deepseek-flash',
        };
      },
    },
    messages: buildPromptFirstScriptMessages({
      brief: 'إعلان معجم ستوديو',
      targetDurationSec: 60,
      aspectRatio: '9:16',
      language: 'ar',
      minWords: 110,
      maxWords: 145,
      targetSentences: 10,
      screenshotCount: 2,
      screenshotEvidenceText: 'Screenshot #1: Hero',
    }),
    brief: 'إعلان معجم ستوديو',
    heuristicLanguage: 'ar',
    heuristicTone: 'tech_saas',
  });
  assert.strictEqual(seenCalls.length, 2, 'Must retry exactly once on finish_reason="length"');
  assert.strictEqual(seenCalls[0].jsonMode, true, 'Script must force jsonMode=true (response_format: json_object)');
  assert.strictEqual(seenCalls[0].deferJsonValidation, true, 'Must disable provider internal identical-settings retry');
  assert.strictEqual(seenCalls[0].maxTokens, PROMPT_FIRST_INITIAL_MAX_TOKENS);
  assert.strictEqual(seenCalls[1].maxTokens, PROMPT_FIRST_INITIAL_MAX_TOKENS * 2, 'Retry must double max_tokens');
  assert.strictEqual(retryResult.parsed.degraded, false);
  assert.strictEqual(retryResult.usage.calls, 2);

  // Case E: Both attempts truncated mid-string -> still returns usable script + warning without throwing
  const doubleTruncated = await generatePromptFirstScriptWithRetry({
    llm: {
      generateCompletion: async () => '',
      generateCompletionWithUsage: async () => ({
        content: truncatedJsonRaw,
        finishReason: 'length',
        usage: { prompt_tokens: 900, completion_tokens: 2000 },
        model: 'deepseek-flash',
      }),
    },
    messages: buildPromptFirstScriptMessages({
      brief: 'إعلان معجم ستوديو',
      targetDurationSec: 30,
      aspectRatio: '9:16',
      language: 'ar',
      minWords: 55,
      maxWords: 75,
      targetSentences: 6,
      screenshotCount: 1,
      screenshotEvidenceText: 'Screenshot #1: Hero',
    }),
    brief: 'إعلان معجم ستوديو',
    heuristicLanguage: 'ar',
    heuristicTone: 'tech_saas',
  });
  assert.strictEqual(doubleTruncated.attempts, 3); // 1 initial + 1 length-doubling retry + 1 JSON repair call
  assert.strictEqual(doubleTruncated.parsed.degraded, true);
  assert.ok(doubleTruncated.parsed.parseWarning.length > 0);
  assert.ok(doubleTruncated.parsed.scriptText.includes('حوّل أفكارك إلى حركة'));

  console.log('  [PASS 1] Prompt-First unit helpers, plain-text parser, double-budget retry, & truncated fallback verified.');

  // 2. Synthesize deterministic 6.2s Arabic-length placeholder MP3 for mocked TTS
  const mockMp3Path = path.join(OUT_DIR, 'mock_tts.mp3');
  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      "aevalsrc='0.30*sin(2*PI*220*t)*lt(t,2.0) + 0.30*sin(2*PI*330*t)*gte(t,2.0)*lt(t,4.0) + 0.30*sin(2*PI*440*t)*gte(t,4.0)':s=48000:d=6.20",
      '-c:a',
      'libmp3lame',
      '-b:a',
      '128k',
      mockMp3Path,
    ],
    { stdio: 'pipe' }
  );
  const mockMp3B64 = fs.readFileSync(mockMp3Path).toString('base64');

  const nextBin = path.resolve(__dirname, '../../node_modules/next/dist/bin/next');
  const nextProc = spawn(
    process.execPath,
    [nextBin, 'dev', '-p', String(PORT), '-H', '127.0.0.1'],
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
  try {
    await waitForNextReady(`${BASE_URL}/ar/demo`);
    browserHandle = await launchOfflineLabBrowser({ viewport: { width: 1440, height: 960 } });
    const context = browserHandle.context;
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);

    let ttsCallCount = 0;
    let transcriptCallCount = 0;
    let uploadCallCount = 0;

    // Build deterministic character-level ElevenLabs alignment for the 3-line Arabic script
    const makeCharAlignment = (fullText: string, totalDurSec: number) => {
      const chars = Array.from(fullText);
      const step = totalDurSec / Math.max(1, chars.length);
      return {
        characters: chars,
        character_start_times_seconds: chars.map((_, i) => Number((i * step).toFixed(4))),
        character_end_times_seconds: chars.map((_, i) => Number(((i + 1) * step).toFixed(4))),
      };
    };

    await context.route('**/*', async (route: any) => {
      const reqUrl = route.request().url();
      const parsed = new URL(reqUrl);
      if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
        return route.abort();
      }
      if (parsed.pathname === '/api/upload/presign' || parsed.pathname === '/api/upload/direct' || parsed.pathname === '/api/upload/complete') {
        uploadCallCount += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            alreadyUploaded: true,
            asset: {
              uploadSessionId: 'mock-upload-session-1',
              url: `${BASE_URL}/mock.mp3`,
              key: 'mock/mock.mp3',
            },
          }),
        });
      }
      if (parsed.pathname === '/api/transcript') {
        transcriptCallCount += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            transcript: 'تسجيل خارجي جاهز للاختبار.',
            segments: [
              {
                id: 'stt_ext_1',
                start: 0,
                end: 6.2,
                text: 'تسجيل خارجي جاهز للاختبار الآن.',
                words: [
                  { word: 'تسجيل', start: 0.0, end: 1.0 },
                  { word: 'خارجي', start: 1.0, end: 2.0 },
                  { word: 'جاهز', start: 2.0, end: 3.1 },
                  { word: 'للاختبار', start: 3.1, end: 4.6 },
                  { word: 'الآن.', start: 4.6, end: 6.2 },
                ],
              },
            ],
          }),
        });
      }
      if (parsed.pathname === '/api/demo/prompt-first/prepare') {
        const body = JSON.parse(route.request().postData() || '{}');
        const shots = body.screenshots || [];
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            scriptText:
              'اكتشف لوحة معجم الاحترافية الآن.\nراقب سرعة الأداء بدقة عالية.\nابدأ إنتاج فيديوهاتك بسهولة.',
            detectedLanguage: 'ar',
            detectedTone: 'commercial_energetic',
            suggestedTitle: 'معجم استوديو',
            unsupportedNotice:
              'ملاحظة: اللقطات لا تعرض تطبيق الموبايل لذلك ركّز النص على لوحة التحكم الظاهرة فقط.',
            parseWarning:
              'تم قطع رد النموذج قبل اكتماله، لذا عُرض النص المتاح للمراجعة والتعديل قبل التوليد.',
            degraded: true,
            screenshotAnalyses: shots.map((s: any, idx: number) => ({
              shotId: s.id,
              assetName: s.name,
              regionSource: 'vision',
              visionModel: 'google/gemma-4-31B-it',
              visionReason: 'Mocked Vision OK',
              description: idx === 0 ? 'Dashboard header and KPIs' : 'Analytics timing view',
              extractedText: idx === 0 ? 'GLOBAL UPTIME 99.98%' : 'P95 LATENCY 12ms',
              visibleText: idx === 0 ? ['GLOBAL UPTIME', '99.98%'] : ['P95 LATENCY', '12ms'],
              objects: ['dashboard panel'],
              detectedRegions: [
                {
                  label: idx === 0 ? 'Uptime Card' : 'Latency Card',
                  kind: 'ui_panel',
                  x: idx === 0 ? 12 : 42,
                  y: 12,
                  width: 52,
                  height: 60,
                  text: idx === 0 ? '99.98%' : '12ms',
                },
              ],
              suggestedFocusRegion: { x: idx === 0 ? 12 : 42, y: 12, width: 52, height: 60 },
            })),
            suggestedVoices: rankedEg.suggestedVoices.map((v) => ({ ...v, previewUrl: '' })),
            allArabicVoices: rankedEg.allArabicVoices.map((v) => ({ ...v, previewUrl: '' })),
            usage: {
              vision: {
                calls: shots.length,
                promptTokens: 3000,
                completionTokens: 700,
                costUsd: 0.00051,
                model: 'google/gemma-4-31B-it',
              },
              deepseek: {
                calls: 1,
                promptTokens: 2100,
                completionTokens: 180,
                cacheHitTokens: 0,
                costUsd: 0.00107,
                model: 'deepseek-chat',
              },
              totalCostUsd: 0.00158,
            },
          }),
        });
      }
      if (parsed.pathname === '/api/demo/prompt-first/tts') {
        ttsCallCount += 1;
        const body = JSON.parse(route.request().postData() || '{}');
        const ttsText = String(body.text || '');
        const alignment = makeCharAlignment(ttsText, 6.2);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            voiceId: body.voiceId,
            voiceName: body.voiceName || body.voiceId,
            modelId: 'eleven_multilingual_v2',
            language: 'ar',
            characters: ttsText.length,
            durationSec: 6.2,
            costUsd: 0.0198,
            ttsLatencyMs: 1120,
            timingSource: 'elevenlabs_alignment',
            sttCalled: false,
            savedSttLatencyMs: 5744,
            savedSttCostUsd: 0.000413,
            savedSttCredits: 2,
            alignment,
            mimeType: 'audio/mpeg',
            audioBase64: mockMp3B64,
          }),
        });
      }
      if (parsed.pathname === '/api/demo/stock-media') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            stockBySegment: {},
            usage: { provider: 'pixabay+deepinfra', model: 'none', promptTokens: 0, completionTokens: 0, visionCalls: 0, costUsd: 0 },
          }),
        });
      }
      return route.continue();
    });

    await page.goto(`${BASE_URL}/ar/demo`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="prompt-first-panel"]');

    // Create 2 genuinely distinct crisp 1920x1080 PNG layouts via canvas inside browser
    const shot1Path = path.join(OUT_DIR, 'shot_1.png');
    const shot2Path = path.join(OUT_DIR, 'shot_2.png');
    const [b64A, b64B]: [string, string] = await page.evaluate(() => {
      const c1 = document.createElement('canvas');
      c1.width = 1920;
      c1.height = 1080;
      const ctx1 = c1.getContext('2d')!;
      ctx1.fillStyle = '#09111F';
      ctx1.fillRect(0, 0, 1920, 1080);
      ctx1.fillStyle = '#14223B';
      ctx1.fillRect(220, 110, 900, 520);
      ctx1.strokeStyle = '#0EA5E9';
      ctx1.lineWidth = 8;
      ctx1.strokeRect(220, 110, 900, 520);
      ctx1.fillStyle = '#0EA5E9';
      ctx1.font = 'bold 54px sans-serif';
      ctx1.fillText('GLOBAL UPTIME', 280, 230);
      ctx1.fillStyle = '#FFFFFF';
      ctx1.font = 'bold 170px sans-serif';
      ctx1.fillText('99.98%', 280, 460);

      const c2 = document.createElement('canvas');
      c2.width = 1920;
      c2.height = 1080;
      const ctx2 = c2.getContext('2d')!;
      ctx2.fillStyle = '#0E1B16';
      ctx2.fillRect(0, 0, 1920, 1080);
      ctx2.fillStyle = '#163529';
      ctx2.fillRect(820, 390, 960, 580);
      ctx2.strokeStyle = '#10B981';
      ctx2.lineWidth = 8;
      ctx2.strokeRect(820, 390, 960, 580);
      ctx2.fillStyle = '#10B981';
      ctx2.font = 'bold 58px sans-serif';
      ctx2.fillText('EDGE LATENCY', 890, 520);
      ctx2.fillStyle = '#FFFFFF';
      ctx2.font = 'bold 170px sans-serif';
      ctx2.fillText('12ms', 890, 740);
      ctx2.fillStyle = '#34D399';
      ctx2.fillRect(140, 160, 520, 220);

      return [
        c1.toDataURL('image/png').split(',')[1],
        c2.toDataURL('image/png').split(',')[1],
      ];
    });
    fs.writeFileSync(shot1Path, Buffer.from(b64A, 'base64'));
    fs.writeFileSync(shot2Path, Buffer.from(b64B, 'base64'));

    await page.locator('[data-testid="prompt-first-brief"]').fill(
      'أريد إعلاناً مدته 30 ثانية يعرض لوحة الأداء وتطبيق الموبايل'
    );
    await page.locator('[data-testid="prompt-first-screenshots-input"]').setInputFiles([
      shot1Path,
      shot2Path,
    ]);
    await page.waitForSelector('[data-testid="prompt-first-shot-chip-1"]');

    // Check estimated cost is shown BEFORE paid calls
    const estText = await page.locator('[data-testid="prompt-first-estimated-cost"]').innerText();
    assert.ok(estText.includes('$'), 'Estimated cost must be visible before running paid calls');

    // Step 1: Prepare
    await page.locator('[data-testid="prompt-first-primary-btn"]').click();
    await page.waitForSelector('[data-testid="prompt-first-script-editor"]');
    const warningText = await page.locator('[data-testid="prompt-first-parse-warning"]').innerText();
    assert.ok(warningText.includes('تم قطع'), 'Degraded parseWarning banner must render in UI');
    const noticeText = await page.locator('[data-testid="prompt-first-unsupported-notice"]').innerText();
    assert.ok(noticeText.includes('ملاحظة'), 'Unsupported claim warning line must display cleanly');
    await page.waitForSelector('[data-testid="prompt-first-voice-card-2"]');

    // Edit script inline + pick suggested voice #2
    await page.locator('[data-testid="prompt-first-voice-card-1"]').click();
    await page.locator('[data-testid="prompt-first-script-editor"]').fill(
      'راقب أداء منصتك لحظياً.\nسرعة استجابة فائقة.\nابدأ الآن من الاستوديو.'
    );

    // Step 2: Build video via TTS (MUST make ZERO /api/transcript calls and ZERO Wasabi upload!)
    await page.locator('[data-testid="prompt-first-primary-btn"]').click();
    await page.waitForSelector('[data-testid="prompt-first-actual-cost"]');
    await page.waitForSelector('[data-testid="demo-audit-status"]');
    assert.strictEqual(ttsCallCount, 1, 'TTS endpoint should execute exactly once');
    assert.strictEqual(transcriptCallCount, 0, 'Generated narration must make ZERO /api/transcript calls!');
    assert.strictEqual(uploadCallCount, 0, 'Generated narration must NOT upload TTS audio to storage for STT!');

    const timingBadge = await page.locator('[data-testid="prompt-first-timing-source"]').innerText();
    assert.ok(timingBadge.includes('ElevenLabs') || timingBadge.includes('elevenlabs'), `Expected ElevenLabs timing source badge, got: ${timingBadge}`);
    const reportTiming = await page.locator('[data-testid="demo-timing-source"]').innerText();
    assert.ok(reportTiming.includes('timing=elevenlabs_alignment'), `Expected timing=elevenlabs_alignment, got: ${reportTiming}`);
    assert.ok(reportTiming.includes('sttCalls=0'), `Expected sttCalls=0, got: ${reportTiming}`);

    const captionChunkTexts = await page
      .locator('[data-testid="demo-caption-chunks"] [data-testid^="demo-caption-chunk-"]')
      .allTextContents();
    assert.ok(captionChunkTexts.length >= 1, `Expected aligned phrase caption chunks, got ${captionChunkTexts.length}`);
    assert.ok(captionChunkTexts[0].includes('سرعة استجابة فائقة'), `Expected aligned sentence caption chunk, got: ${captionChunkTexts.join(' | ')}`);
    console.log('  [PASS] Generated narration: 0 /api/transcript calls, 0 upload calls,', reportTiming, 'chunks:', captionChunkTexts);

    const auditText = await page.locator('[data-testid="demo-audit-status"]').innerText();
    assert.ok(auditText.includes('Pre-Export Crop Audit Passed'), `Audit failed: ${auditText}`);
    assert.ok(!auditText.includes('share nearly identical framing'), `Expected zero consecutive duplicate framing warnings, got: ${auditText}`);

    // Export MP4 & check Handoff button is ready
    assert.strictEqual(await page.locator('[data-testid="demo-open-in-studio-btn"]').isDisabled(), false);
    await page.locator('[data-testid="demo-export-btn"]').click();
    await page.waitForSelector('[data-testid="demo-download-link"]', { timeout: 60_000 });

    const outMp4 = path.join(OUT_DIR, 'prompt_first_offline.mp4');
    const mp4Bytes: number[] = await page.evaluate(async () => {
      const a = document.querySelector('[data-testid="demo-download-link"]') as HTMLAnchorElement;
      const r = await fetch(a.href);
      return Array.from(new Uint8Array(await r.arrayBuffer()));
    });
    fs.writeFileSync(outMp4, Buffer.from(mp4Bytes));
    const probe = runFfprobeJson(outMp4);
    const dur = Number(probe.format?.duration || 0);
    assert.ok(Math.abs(dur - 6.2) <= 0.15, `Exported duration ${dur}s must match 6.2s narration`);

    // Verify custom audio upload skips ElevenLabs TTS completely AND routes through /api/transcript
    await page.locator('[data-testid="prompt-first-custom-audio-input"]').setInputFiles(mockMp3Path);
    await page.waitForSelector('[data-testid="prompt-first-custom-audio-badge"]');
    await page.locator('[data-testid="prompt-first-primary-btn"]').click();
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="demo-timing-source"]');
        return el && el.textContent?.includes('api_transcript');
      },
      { timeout: 15_000 }
    );
    assert.strictEqual(ttsCallCount, 1, 'Custom uploaded recording must skip ElevenLabs TTS');
    assert.ok(transcriptCallCount >= 1, `Uploaded recording must still use /api/transcript (got ${transcriptCallCount})`);
    const extTiming = await page.locator('[data-testid="demo-timing-source"]').innerText();
    assert.ok(extTiming.includes('timing=api_transcript'), `Expected timing=api_transcript on uploaded recording, got: ${extTiming}`);

    // Verify Advanced Mode toggle still switches seamlessly
    await page.locator('[data-testid="demo-mode-advanced"]').click();
    await page.waitForSelector('[data-testid="demo-script-input"]');

    console.log(`  [PASS 2] Prompt-First E2E (prepare -> edit -> voice select -> TTS -> export ${dur.toFixed(2)}s -> custom audio skip -> advanced toggle) PASSED!`);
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
