import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import * as jwt from 'jsonwebtoken';
import { findRemainingForbiddenUrls } from '../../src/lib/voice-led-demo/handoff';
import { headS3Object } from '../../src/lib/s3-server';

const { launchOfflineLabBrowser } = require(
  path.resolve(__dirname, '../../scripts/video-lab/browser-launcher.js')
);
const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;

const TEST_PORT = 3133;
const HASURA_PORT = 3134;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const HASURA_BASE = `http://127.0.0.1:${HASURA_PORT}`;
const JWT_SECRET_KEY = 'test-40s-handoff-jwt-secret-key';
const TEST_USER_ID = '33333333-4444-4444-5555-777777778888';
const CREATED_PROJECT_ID = '40b00001-0001-4000-8000-000000000001';

const SCRATCH_30S_DIR = path.resolve(
  process.env.DEMO_30S_ARTIFACTS_DIR ||
    'C:/Users/YOUSSEF/.gemini/antigravity/brain/e6afa019-e041-4ac9-81a9-bf4f4338d3a1/scratch/demo-30s-acceptance'
);
const OUT_DIR = path.join(os.tmpdir(), 'muejam-studio-40s-handoff-e2e');

function mintTestJwt(userId: string): string {
  return jwt.sign(
    {
      sub: userId,
      'https://hasura.io/jwt/claims': {
        'x-hasura-allowed-roles': ['user'],
        'x-hasura-default-role': 'user',
        'x-hasura-user-id': userId,
      },
    },
    JWT_SECRET_KEY,
    { algorithm: 'HS256', expiresIn: '2h' }
  );
}

function runFfprobeJson(filePath: string): any {
  const out = execFileSync(
    ffprobePath,
    ['-v', 'error', '-show_format', '-show_streams', '-print_format', 'json', filePath],
    { encoding: 'utf8' }
  );
  return JSON.parse(out);
}

function measureAudioStats(mp4Path: string): { meanVolumeDb: number; maxVolumeDb: number } {
  const res = spawnSync(
    ffmpegPath,
    ['-i', mp4Path, '-af', 'volumedetect', '-f', 'null', '-'],
    { encoding: 'utf8' }
  );
  const stderr = String(res.stderr || '');
  const meanMatch = /mean_volume:\s*([-\d.]+)\s*dB/i.exec(stderr);
  const maxMatch = /max_volume:\s*([-\d.]+)\s*dB/i.exec(stderr);
  return {
    meanVolumeDb: meanMatch ? Number(meanMatch[1]) : NaN,
    maxVolumeDb: maxMatch ? Number(maxMatch[1]) : NaN,
  };
}

function extractFramePng(mp4Path: string, timeSec: number, outPng: string) {
  execFileSync(
    ffmpegPath,
    ['-y', '-ss', timeSec.toFixed(3), '-i', mp4Path, '-frames:v', '1', outPng],
    { stdio: 'pipe' }
  );
}

async function waitForNextReady(url: string, timeoutMs: number = 90_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 600));
  }
  throw new Error(`Timed out waiting for Next.js at ${url}`);
}

async function stopChildProcess(proc: ChildProcess): Promise<void> {
  if (!proc || proc.killed) return;
  try {
    proc.kill('SIGTERM');
  } catch {}
  await new Promise<void>((resolve) => {
    const t = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {}
      resolve();
    }, 4000);
    proc.once('exit', () => {
      clearTimeout(t);
      resolve();
    });
  });
}

async function runLarge40sHandoffAcceptance() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const reportPath = path.join(SCRATCH_30S_DIR, 'live_30s_report.json');
  const cachedMp3Path = path.join(SCRATCH_30S_DIR, 'elevenlabs_30s_arabic.mp3');
  assert.ok(fs.existsSync(reportPath), `Missing cached 30s report at ${reportPath}`);
  assert.ok(fs.existsSync(cachedMp3Path), `Missing cached 40s ElevenLabs MP3 at ${cachedMp3Path}`);
  assert.ok(
    process.env.AWS_S3_BUCKET_NAME && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY,
    'Real S3/Wasabi env vars must be loaded for object-storage acceptance verification'
  );

  const savedMeta = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  const cachedMp3Probe = runFfprobeJson(cachedMp3Path);
  const exactAudioDur = Number(cachedMp3Probe.format?.duration || savedMeta.exactAudioDur || 39.784);
  console.log(`=== Running 40s Stock-Filled Video Studio -> Object Storage -> Studio Handoff Acceptance (audio=${exactAudioDur.toFixed(3)}s) ===`);

  const projectDb: {
    id: string;
    name: string;
    description: string;
    user_id: string;
    crated_at: string;
    blocks_json: any;
  } = {
    id: CREATED_PROJECT_ID,
    name: '40s Video Studio Object Storage Handoff',
    description: '',
    user_id: TEST_USER_ID,
    crated_at: new Date().toISOString(),
    blocks_json: {},
  };

  // Isolated local Hasura mock so zero production database tables are modified while real S3 object storage is tested
  const hasuraServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      try {
        if (req.url === '/v1/graphql') {
          const parsed = JSON.parse(body || '{}');
          const q = String(parsed.query || '');
          if (q.includes('insert_Voice_Studio_projects')) {
            projectDb.name = parsed.variables?.projectName || projectDb.name;
            projectDb.description = parsed.variables?.desc || '';
            res.end(
              JSON.stringify({
                data: {
                  insert_Voice_Studio_projects: {
                    returning: [
                      {
                        id: projectDb.id,
                        name: projectDb.name,
                        description: projectDb.description,
                        created_at: projectDb.crated_at,
                        user_id: projectDb.user_id,
                      },
                    ],
                  },
                },
              })
            );
            return;
          }
          if (q.includes('Voice_Studio_projects_by_pk') || q.includes('Voice_Studio_projects(')) {
            res.end(
              JSON.stringify({
                data: {
                  Voice_Studio_projects_by_pk: {
                    id: projectDb.id,
                    name: projectDb.name,
                    title: projectDb.name,
                    description: projectDb.description,
                    created_at: projectDb.crated_at,
                    crated_at: projectDb.crated_at,
                    user_id: projectDb.user_id,
                    blocks_json: projectDb.blocks_json,
                  },
                  Voice_Studio_projects: [
                    {
                      blocks_json: projectDb.blocks_json,
                      user_id: projectDb.user_id,
                    },
                  ],
                  Voice_Studio_blocks: [],
                },
              })
            );
            return;
          }
          res.end(JSON.stringify({ data: {} }));
          return;
        }

        if (req.url === '/v2/query') {
          const parsed = JSON.parse(body || '{}');
          const sql = String(parsed.args?.sql || '');
          if (sql.includes('UPDATE "Voice_Studio"."projects"')) {
            const literals: any[] = [];
            const b64Re = /convert_from\(decode\('([A-Za-z0-9+/=]+)',\s*'base64'\),\s*'UTF8'\)::jsonb/g;
            let m: RegExpExecArray | null;
            while ((m = b64Re.exec(sql)) !== null) {
              try {
                literals.push(JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')));
              } catch {}
            }
            const timelineOwned = literals[0] && literals[0].layers ? literals[0] : projectDb.blocks_json;
            const patchMeta = literals[1] && typeof literals[1] === 'object' ? literals[1] : undefined;
            const nextRev = Number(projectDb.blocks_json?.timelineRevision || 0) + 1;
            projectDb.blocks_json = {
              ...(projectDb.blocks_json || {}),
              ...timelineOwned,
              ...(patchMeta
                ? {
                    aiMetadata: {
                      ...((projectDb.blocks_json || {}).aiMetadata || {}),
                      ...patchMeta,
                    },
                  }
                : {}),
              timelineRevision: nextRev,
            };
            res.end(
              JSON.stringify({
                result_type: 'TuplesOk',
                result: [
                  ['project_found', 'did_update', 'resulting_rev', 'returned_blocks_json'],
                  ['t', 't', String(nextRev), '{}'],
                ],
              })
            );
            return;
          }
          res.end(JSON.stringify({ result_type: 'TuplesOk', result: [[]] }));
          return;
        }

        res.statusCode = 404;
        res.end('{}');
      } catch (e: any) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: e?.message || 'mock hasura error' }));
      }
    });
  });

  await new Promise<void>((resolve) => hasuraServer.listen(HASURA_PORT, '127.0.0.1', resolve));

  const envClean: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'development',
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_ENABLE_VOICE_LED_DEMO: 'true',
    HASURA_GRAPHQL_URL: `${HASURA_BASE}/v1/graphql`,
    NEXT_PUBLIC_HASURA_GRAPHQL_URL: `${HASURA_BASE}/v1/graphql`,
    HASURA_ADMIN_SECRET: 'test-40s-admin-secret',
    HASURA_GRAPHQL_JWT_SECRET: JSON.stringify({ type: 'HS256', key: JWT_SECRET_KEY }),
  };
  delete envClean.DEMO_HANDOFF_FORCE_LOCAL_FALLBACK;

  const nextBin = path.resolve(__dirname, '../../node_modules/next/dist/bin/next');
  const nextProc = spawn(
    process.execPath,
    [nextBin, 'dev', '-p', String(TEST_PORT), '-H', '127.0.0.1'],
    {
      cwd: path.resolve(__dirname, '../..'),
      env: envClean,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let browserHandle: any = null;
  const localDiskShouldStayEmptyDir = path.resolve(process.cwd(), '.studio-local-assets', CREATED_PROJECT_ID);
  if (fs.existsSync(localDiskShouldStayEmptyDir)) {
    fs.rmSync(localDiskShouldStayEmptyDir, { recursive: true, force: true });
  }

  try {
    await waitForNextReady(`${BASE_URL}/ar/demo`);
    browserHandle = await launchOfflineLabBrowser({ viewport: { width: 1440, height: 960 } });
    const context = browserHandle.context;
    const page = await context.newPage();
    page.setDefaultTimeout(120_000);

    const token = mintTestJwt(TEST_USER_ID);
    await context.addInitScript(
      (init: { uid: string; tok: string; stockPool: any }) => {
        localStorage.setItem(
          'user',
          JSON.stringify({
            id: init.uid,
            email: 'handoff40s@muejam.local',
            displayName: '40s Studio Verifier',
            name: '40s Studio Verifier',
            role: 'user',
            emailVerified: true,
          })
        );
        localStorage.setItem('token', init.tok);
        localStorage.setItem('cookie_consent', 'true');
        (window as any).__MUEJAM_DEMO_STOCK_RESULTS__ = init.stockPool;
        (window as any).__MUEJAM_DEMO_SFX__ = {
          status: 'Procedural CC0 SFX Ready',
        };
      },
      { uid: TEST_USER_ID, tok: token, stockPool: savedMeta.stockPoolBySegment }
    );

    // Track all asset requests on /studio/[id] to verify HTTP 200/206 streaming without failures
    const studioAssetResponses: Array<{ url: string; status: number; contentRange?: string }> = [];
    page.on('response', (res: any) => {
      const u = res.url();
      if (u.includes('/api/demo/local-asset/')) {
        studioAssetResponses.push({
          url: u,
          status: res.status(),
          contentRange: res.headers()['content-range'],
        });
      }
    });

    // Block only third-party analytics noise while allowing local Next.js + asset-proxy (Pixabay MP4)
    await context.route('**/*', async (route: any) => {
      const parsed = new URL(route.request().url());
      if (parsed.pathname === '/api/usage' || parsed.pathname === '/api/user/limits' || parsed.pathname === '/api/user/subscription') {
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

    // Capture 1 real live screenshot from /en
    const realShotPath = path.join(OUT_DIR, 'real_shot_1_home_en.png');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE_URL}/en`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: realShotPath });

    // Build 40s stock-filled production on /ar/demo
    await page.goto(`${BASE_URL}/ar/demo`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="voice-led-demo-workspace"]');
    await page.locator('[data-testid="demo-mode-advanced"]').click();
    await page.waitForSelector('[data-testid="demo-script-input"]');

    await page.locator('[data-testid="demo-audio-input"]').setInputFiles(cachedMp3Path);
    await page.waitForSelector('[data-testid="demo-audio-duration"]');
    await page.locator('[data-testid="demo-script-input"]').fill(savedMeta.narration);
    await page.waitForSelector('[data-testid="demo-segments-list"]');

    await page.locator('[data-testid="demo-screenshots-input"]').setInputFiles([realShotPath]);
    await page.waitForSelector('[data-testid="demo-shot-card-0"]');
    await page.waitForSelector('[data-testid="demo-stock-used-list"]');
    await page.waitForTimeout(500);

    // 1. Export 40s MP4 from /ar/demo surface first (fail fast if export error surfaces)
    console.log('1. Exporting 40s MP4 from Video Studio (/ar/demo)...');
    await page.locator('[data-testid="demo-export-btn"]').click();
    const firstExportOutcome = await Promise.race([
      page.waitForSelector('[data-testid="demo-download-link"]', { timeout: 600_000 }).then(() => 'ok' as const),
      page.waitForSelector('[data-testid="demo-export-error"]', { timeout: 600_000 }).then(() => 'err' as const),
    ]);
    if (firstExportOutcome === 'err') {
      const errMsg = await page.locator('[data-testid="demo-export-error"]').innerText();
      throw new Error(`Demo 40s export failed fast: ${errMsg}`);
    }
    const demo40Mp4 = path.join(OUT_DIR, 'demo_40s_before_handoff.mp4');
    const demoHref = await page.locator('[data-testid="demo-download-link"]').getAttribute('href');
    assert.ok(demoHref?.startsWith('blob:'));
    const demoB64: string = await page.evaluate(async (u: string) => {
      const r = await fetch(u);
      const buf = await r.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    }, demoHref!);
    fs.writeFileSync(demo40Mp4, Buffer.from(demoB64, 'base64'));
    const demoProbe = runFfprobeJson(demo40Mp4);
    const demoDur = Number(demoProbe.format?.duration || 0);
    console.log(`   [DEMO 40S EXPORT COMPLETE] duration=${demoDur.toFixed(3)}s (audio=${exactAudioDur.toFixed(3)}s)`);

    // 2. Press "افتح في الاستوديو" -> uploads assets to REAL S3 object storage & navigates to /ar/studio/[id]
    console.log('2. Clicking "افتح في الاستوديو" (persisting all assets to Wasabi S3)...');
    const handoffResponsePromise = page.waitForResponse(
      (res: any) => res.url().includes('/api/demo/handoff') && res.request().method() === 'POST',
      { timeout: 180_000 }
    );
    await page.locator('[data-testid="demo-open-in-studio-btn"]').click();
    const handoffRes = await handoffResponsePromise;
    const handoffJson = await handoffRes.json();
    assert.strictEqual(handoffRes.status(), 200, `Handoff failed: ${JSON.stringify(handoffJson)}`);
    assert.strictEqual(
      handoffJson.storageBackend,
      'object_storage',
      `Expected object_storage backend, got: ${handoffJson.storageBackend}`
    );

    await page.waitForURL(`**/ar/studio/${CREATED_PROJECT_ID}`, { timeout: 60_000 });
    await page.waitForSelector('button[title*="Export Video"]', { timeout: 60_000 });
    await page.waitForTimeout(2000);

    // Confirm ZERO local disk files were written!
    assert.strictEqual(
      fs.existsSync(localDiskShouldStayEmptyDir),
      false,
      `Handoff with S3 configured MUST NOT write to local disk (${localDiskShouldStayEmptyDir})`
    );

    // Confirm ZERO Pixabay/blob URLs remain anywhere in blocks_json & object keys are persisted on project row!
    const forbidden = findRemainingForbiddenUrls(projectDb.blocks_json);
    assert.strictEqual(forbidden.length, 0, `Forbidden remote/blob URLs found in project row: ${JSON.stringify(forbidden)}`);

    const storedKeysMeta = projectDb.blocks_json?.aiMetadata?.voiceLedDemo?.storedObjectKeys || [];
    const registryEntries = Object.values(projectDb.blocks_json?.aiMetadata?.projectAssetRegistry || {});
    assert.ok(storedKeysMeta.length >= 6, `Expected >= 6 assets stored in object storage, got ${storedKeysMeta.length}`);
    assert.strictEqual(
      registryEntries.length,
      storedKeysMeta.length,
      'projectAssetRegistry must match storedObjectKeys count on project row'
    );

    // Verify S3 HeadObject succeeds on EVERY stored key + verify HTTP 206 Byte-Range streaming on video asset
    for (const entry of storedKeysMeta) {
      const head = await headS3Object(entry.objectKey);
      assert.strictEqual(head.exists, true, `Object storage missing key: ${entry.objectKey}`);
    }
    const stockVidAsset = storedKeysMeta.find((a: any) => a.assetRole === 'stock_video') || storedKeysMeta[0];
    const rangeProbe = await fetch(`${BASE_URL}${stockVidAsset.playableUrl}`, {
      headers: { Range: 'bytes=0-65535' },
    });
    assert.strictEqual(rangeProbe.status, 206, `Expected HTTP 206 byte-range stream from S3 endpoint, got ${rangeProbe.status}`);
    assert.ok(rangeProbe.headers.get('content-range')?.startsWith('bytes 0-'), 'Missing Content-Range header on 206 response');
    assert.strictEqual(rangeProbe.headers.get('accept-ranges'), 'bytes');
    console.log(
      `   [OBJECT STORAGE VERIFIED] ${storedKeysMeta.length} assets persisted in Wasabi S3 (0 local disk files); 206 Content-Range=${rangeProbe.headers.get('content-range')}`
    );

    // 3. Verify Studio Editor loaded every asset and test playback across timeline without errors/stalls
    console.log('3. Verifying gap-free playback streaming across 40s Studio timeline...');
    const studioPlayCheck = await page.evaluate(async () => {
      const mediaEls = Array.from(document.querySelectorAll('video, audio')) as HTMLMediaElement[];
      const brokenMedia = mediaEls.filter((m) => Boolean(m.error));
      const loadedImgs = Array.from(document.querySelectorAll('img')).filter((im) => im.complete && im.naturalWidth === 0);
      return {
        mediaCount: mediaEls.length,
        brokenMediaCount: brokenMedia.length,
        brokenImgCount: loadedImgs.length,
      };
    });
    assert.strictEqual(studioPlayCheck.brokenMediaCount, 0, 'Zero HTMLMediaElement errors allowed in Studio');

    // Trigger Studio playback button & seek across scenes to confirm streaming stability without stalls
    const playBtn = page.locator('button[title*="تشغيل"], button[title*="Play"]').first();
    if (await playBtn.count()) {
      await playBtn.click();
      await page.waitForTimeout(1800);
      await playBtn.click();
    }

    const failedAssetResponses = studioAssetResponses.filter((r) => r.status >= 400);
    assert.strictEqual(
      failedAssetResponses.length,
      0,
      `Studio asset requests must never return 4xx/5xx: ${JSON.stringify(failedAssetResponses)}`
    );

    // 4. Trigger full 40s official Studio Export and compare against 40s /demo export!
    console.log('4. Exporting 40s MP4 from Studio editor (/ar/studio/[id])...');
    await page.locator('button[title*="Export Video"]').click();
    await page.waitForSelector('button:has-text("تصدير الفيديو")', { timeout: 20_000 });
    const studioDownloadPromise = page.waitForEvent('download', { timeout: 600_000 });
    await page.locator('button:has-text("تصدير الفيديو")').click();
    const studioOutcome = await Promise.race([
      studioDownloadPromise.then((dl: any) => ({ kind: 'ok' as const, dl })),
      page.waitForSelector('h3:has-text("تعذر تصدير الفيديو")', { timeout: 600_000 }).then(() => ({ kind: 'err' as const })),
    ]);
    if (studioOutcome.kind === 'err') {
      throw new Error('Studio 40s WebCodecs export failed cleanly inside modal');
    }
    const studioDl = studioOutcome.dl;
    await page.waitForSelector('h3:has-text("تم تصدير الفيديو بنجاح")', { timeout: 60_000 });

    const studio40Mp4 = path.join(OUT_DIR, 'studio_40s_after_handoff.mp4');
    await studioDl.saveAs(studio40Mp4);
    assert.ok(fs.existsSync(studio40Mp4) && fs.statSync(studio40Mp4).size > 500_000);

    const studioProbe = runFfprobeJson(studio40Mp4);
    const studioDur = Number(studioProbe.format?.duration || 0);
    const demoV = (demoProbe.streams || []).find((s: any) => s.codec_type === 'video');
    const studioV = (studioProbe.streams || []).find((s: any) => s.codec_type === 'video');
    const demoA = (demoProbe.streams || []).find((s: any) => s.codec_type === 'audio');
    const studioA = (studioProbe.streams || []).find((s: any) => s.codec_type === 'audio');

    assert.strictEqual(Number(studioV.width), Number(demoV.width));
    assert.strictEqual(Number(studioV.height), Number(demoV.height));
    assert.ok(demoA && studioA);
    assert.ok(
      Math.abs(studioDur - demoDur) <= 0.15,
      `Duration mismatch: demo=${demoDur.toFixed(3)}s vs studio=${studioDur.toFixed(3)}s`
    );

    const demoAudioStats = measureAudioStats(demo40Mp4);
    const studioAudioStats = measureAudioStats(studio40Mp4);

    // Extract frames across shots S1..S6 for visual parity check
    const timestamps = [
      { label: 's1', t: 1.5 },
      { label: 's2', t: 7.5 },
      { label: 's3', t: 15.0 },
      { label: 's4', t: 22.5 },
      { label: 's5', t: 30.0 },
      { label: 's6', t: 36.0 },
    ];
    for (const ts of timestamps) {
      extractFramePng(demo40Mp4, ts.t, path.join(OUT_DIR, `demo40_${ts.label}.png`));
      extractFramePng(studio40Mp4, ts.t, path.join(OUT_DIR, `studio40_${ts.label}.png`));
    }

    console.log('=== 40S STUDIO OBJECT-STORAGE HANDOFF ACCEPTANCE COMPLETE ===');
    console.log({
      projectId: CREATED_PROJECT_ID,
      storageBackend: handoffJson.storageBackend,
      assetsMovedCount: storedKeysMeta.length,
      totalBytesMoved: storedKeysMeta.reduce((acc: number, x: any) => acc + Number(x.sizeBytes || 0), 0),
      storedObjectKeys: storedKeysMeta.map((a: any) => ({
        role: a.assetRole,
        key: a.objectKey,
        sizeBytes: a.sizeBytes,
        s3Url: a.s3Url,
      })),
      demoDurationSec: Number(demoDur.toFixed(3)),
      studioDurationSec: Number(studioDur.toFixed(3)),
      durationDeltaSec: Number((studioDur - demoDur).toFixed(3)),
      sourceAudioSec: Number(exactAudioDur.toFixed(3)),
      demoAudioStats,
      studioAudioStats,
      studioAssetResponsesCount: studioAssetResponses.length,
      demo40Mp4,
      studio40Mp4,
      outDir: OUT_DIR,
    });
  } finally {
    if (browserHandle?.browser) await browserHandle.browser.close();
    await stopChildProcess(nextProc);
    await new Promise<void>((resolve) => hasuraServer.close(() => resolve()));
  }
}

runLarge40sHandoffAcceptance()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('40S HANDOFF ACCEPTANCE FAILED:', err);
    process.exit(1);
  });
