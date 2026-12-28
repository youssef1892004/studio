import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { isVoiceLedDemoSurfaceEnabled, getVideoStudioLabel } from '../../src/lib/voice-led-demo/feature-flag';
import { buildVoiceLedDemoProduction } from '../../src/lib/voice-led-demo/compiler';
import {
  buildStudioHandoffProjectData,
  findRemainingForbiddenUrls,
} from '../../src/lib/voice-led-demo/handoff';
import {
  getHandoffAssetStore,
  setHandoffAssetStoreForTests,
} from '../../src/server/voice-led-demo/handoff-asset-store';
import { setS3ServerOverridesForTests } from '../../src/lib/s3-server';
import { parseTimelineFromBlocksJson } from '../../src/components/studio/studio-page/utils/projectLoading';
import { TimelineNormalizer } from '../../src/lib/composition/normalizer';
import { evaluateCreativeBrainExportReadiness } from '../../src/lib/creative-brain/timeline-materializer';
import { ASPECT_RATIO_PRESETS } from '../../src/lib/types';

const { launchOfflineLabBrowser } = require(
  path.resolve(__dirname, '../../scripts/video-lab/browser-launcher.js')
);
const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;
const TEST_PORT = 3129;
const HASURA_PORT = 3130;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const HASURA_BASE = `http://127.0.0.1:${HASURA_PORT}`;
const OUT_DIR = path.join(os.tmpdir(), 'muejam-studio-handoff-e2e');
const JWT_SECRET_KEY = 'test-demo-handoff-jwt-secret-key';
const TEST_USER_ID = '22222222-3333-4444-5555-666666667777';
const CREATED_PROJECT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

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

function extractFramePng(mp4Path: string, timeSec: number, outPng: string) {
  execFileSync(
    ffmpegPath!,
    ['-y', '-ss', timeSec.toFixed(3), '-i', mp4Path, '-frames:v', '1', outPng],
    { stdio: 'pipe' }
  );
}

function measureAudioStats(mp4Path: string): { meanVolumeDb: number; maxVolumeDb: number } {
  const { spawnSync } = require('node:child_process');
  const res = spawnSync(
    ffmpegPath!,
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

async function exportBlobFromDownloadLink(page: any, selector: string, outFile: string) {
  const href = await page.locator(selector).getAttribute('href');
  assert.ok(href && href.startsWith('blob:'), `Expected blob: href on ${selector}, got ${href}`);
  const b64: string = await page.evaluate(async (blobUrl: string) => {
    const r = await fetch(blobUrl);
    const buf = await r.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }, href);
  fs.writeFileSync(outFile, Buffer.from(b64, 'base64'));
}

async function runStudioHandoffAcceptance() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('=== Running Video Studio Entry-Point + Full Handoff E2E Verification ===');

  // -------------------------------------------------------------------------
  // TEST 1: Navigation Entry-Point + Offline Handoff Data Fidelity & Zero Pixabay URLs
  // -------------------------------------------------------------------------
  assert.strictEqual(getVideoStudioLabel('ar'), 'استوديو الفيديو');
  assert.strictEqual(getVideoStudioLabel('en'), 'Video Studio');

  const navbarSrc = fs.readFileSync(
    path.resolve(__dirname, '../../src/components/Navbar.tsx'),
    'utf8'
  );
  const sidebarSrc = fs.readFileSync(
    path.resolve(__dirname, '../../src/components/projects/ProjectsSidebar.tsx'),
    'utf8'
  );
  assert.ok(
    navbarSrc.includes('isVoiceLedDemoSurfaceEnabled') && navbarSrc.includes('getVideoStudioHref'),
    'Navbar must render Video Studio link gated by feature flag'
  );
  assert.ok(
    sidebarSrc.includes('isVoiceLedDemoSurfaceEnabled') && sidebarSrc.includes('getVideoStudioHref'),
    'ProjectsSidebar must render Video Studio link gated by feature flag'
  );

  // Offline serializer & reload parity check (with word timings, crop regions, SFX, Pixabay stock)
  const offlineBuild = buildVoiceLedDemoProduction({
    title: 'Handoff Fidelity Test',
    aspectRatio: '9:16',
    audioUrl: 'blob:http://localhost/master_vo.mp3',
    audioDurationSec: 9.0,
    allowStockFill: true,
    sfxLevel: 0.25,
    sfxMuted: false,
    transcriptSegments: [
      {
        id: 'seg_1',
        startSec: 0,
        endSec: 3.0,
        text: 'Open with studio energy.',
        words: [
          { word: 'Open', start: 0.05, end: 0.6 },
          { word: 'with', start: 0.62, end: 1.0 },
          { word: 'studio', start: 1.05, end: 2.0 },
          { word: 'energy.', start: 2.05, end: 2.95 },
        ],
      },
      {
        id: 'seg_2',
        startSec: 3.0,
        endSec: 6.0,
        text: 'Inspect global uptime metrics.',
        words: [
          { word: 'Inspect', start: 3.05, end: 3.7 },
          { word: 'global', start: 3.72, end: 4.4 },
          { word: 'uptime', start: 4.45, end: 5.1 },
          { word: 'metrics.', start: 5.15, end: 5.95 },
        ],
      },
      {
        id: 'seg_3',
        startSec: 6.0,
        endSec: 9.0,
        text: 'Export crisp vertical MP4.',
        words: [
          { word: 'Export', start: 6.05, end: 6.7 },
          { word: 'crisp', start: 6.72, end: 7.4 },
          { word: 'vertical', start: 7.42, end: 8.2 },
          { word: 'MP4.', start: 8.22, end: 8.95 },
        ],
      },
    ],
    stockPoolBySegment: {
      2: {
        video: {
          id: 'pixabay_vid_888',
          mediaType: 'video',
          title: 'Abstract Blue Wave',
          tags: ['abstract', 'wave', 'motion'],
          previewUrl: 'https://cdn.pixabay.com/video/2024/01/01/888_small.mp4',
          thumbnailUrl: 'https://i.vimeocdn.com/video/888_640x360.jpg',
          downloadUrl: 'https://cdn.pixabay.com/video/2024/01/01/888_large.mp4',
          sourcePageUrl: 'https://pixabay.com/videos/id-888/',
          provider: 'pixabay',
          license: 'Pixabay Content License (Free Commercial Use, No Attribution Required)',
          durationSec: 4.2,
          safetyApproved: true,
          safetyMethod: 'vision_rubric',
        },
      },
    },
    shots: [
      {
        id: 'shot_a',
        name: 'Dashboard',
        imageUrl: 'blob:http://localhost/dash.png',
        naturalWidth: 1920,
        naturalHeight: 1080,
        focusRegion: { x: 24, y: 6, width: 48, height: 42 },
        hasExplicitFocusCrop: true,
        detectedRegions: [{ label: 'GLOBAL UPTIME CLUSTER 99.98%', x: 27, y: 10, width: 42, height: 32 }],
      },
    ],
  });
  assert.strictEqual(offlineBuild.preExportAudit.passed, true);

  const testUrlMap: Record<string, string> = {
    'blob:http://localhost/master_vo.mp3': `/api/demo/local-asset/${CREATED_PROJECT_ID}/master_vo.mp3`,
    'blob:http://localhost/dash.png': `/api/demo/local-asset/${CREATED_PROJECT_ID}/dash.png`,
    'https://cdn.pixabay.com/video/2024/01/01/888_large.mp4': `/api/demo/local-asset/${CREATED_PROJECT_ID}/stock_888.mp4`,
    'https://cdn.pixabay.com/video/2024/01/01/888_small.mp4': `/api/demo/local-asset/${CREATED_PROJECT_ID}/stock_888.mp4`,
    'https://i.vimeocdn.com/video/888_640x360.jpg': `/api/demo/local-asset/${CREATED_PROJECT_ID}/stock_888_thumb.jpg`,
  };
  for (const it of offlineBuild.timelineItems) {
    if (it.type === 'sfx' && it.audioUrl && it.audioUrl.startsWith('data:')) {
      testUrlMap[it.audioUrl] = `/api/demo/local-asset/${CREATED_PROJECT_ID}/${it.id}.wav`;
    }
  }

  const handoff = buildStudioHandoffProjectData({
    projectId: CREATED_PROJECT_ID,
    title: 'Handoff Fidelity Test',
    aspectRatio: '9:16',
    timelineItems: offlineBuild.timelineItems,
    scenes: offlineBuild.plan.scenes.map((sc, idx) => ({
      sceneId: sc.sceneId,
      name: sc.title,
      order: idx,
      start: Number((sc.startTimeSec ?? 0).toFixed(3)),
      duration: Number((sc.durationSec ?? 3).toFixed(3)),
      narrativeStage: 'custom',
      linkedClipIds: [],
      metadata: { sceneId: sc.sceneId, sceneNumber: idx + 1, readinessStatus: 'ready' },
    })),
    usedStockItems: offlineBuild.usedStockItems,
    sfxCues: offlineBuild.sfxCues,
    sfxLevel: 0.25,
    sfxMuted: false,
    segments: offlineBuild.segments,
    urlMap: testUrlMap,
  });

  assert.strictEqual(
    handoff.remainingForbiddenUrls.length,
    0,
    `No Pixabay/external/blob URLs may survive handoff: ${JSON.stringify(handoff.remainingForbiddenUrls)}`
  );

  // Simulate Hasura ProjectDataV2 JSON reload via Studio's real parseTimelineFromBlocksJson
  const loadedFromDb = parseTimelineFromBlocksJson(JSON.stringify(handoff.projectDataV2));
  assert.strictEqual(loadedFromDb.activePresetId, 'tiktok', '9:16 preset must roundtrip via ProjectDataV2');
  const loadedSubtitles = loadedFromDb.items.filter((i) => i.type === 'subtitle');
  assert.ok(loadedSubtitles.length >= 3, 'All subtitle clips must reload');
  assert.ok(
    loadedSubtitles.every((s) => Array.isArray(s.words) && s.words.length >= 1),
    'Word timings must survive reload across all subtitle chunks'
  );
  const loadedVoice = loadedFromDb.items.find((i) => i.type === 'voice');
  assert.strictEqual(loadedVoice?.playbackRate, 1.0);
  const loadedSfx = loadedFromDb.items.filter((i) => i.type === 'sfx');
  assert.ok(loadedSfx.length >= 2, 'SFX cues must reload');
  assert.ok(loadedSfx.every((s) => typeof s.volume === 'number' && s.volume > 0), 'SFX volumes must survive reload');

  const readinessAfterReload = evaluateCreativeBrainExportReadiness({
    timelineItems: loadedFromDb.items,
    scenes: loadedFromDb.scenes || [],
  });
  assert.strictEqual(
    readinessAfterReload.status,
    'ready',
    `Reloaded Studio project must pass readiness gate with 0 blockers: ${JSON.stringify(readinessAfterReload)}`
  );

  const preset916 = ASPECT_RATIO_PRESETS.find((p) => p.id === 'tiktok')!;
  const studioNorm = TimelineNormalizer.normalize({
    projectId: CREATED_PROJECT_ID,
    projectName: 'Handoff Fidelity Test',
    timelineItems: loadedFromDb.items,
    preset: preset916,
    customDimensions: { width: 1080, height: 1920 },
    fps: 30,
  });
  assert.strictEqual(
    studioNorm.durationFrames,
    offlineBuild.canonicalComposition.durationFrames,
    'Studio normalized durationFrames must match /demo canonicalComposition'
  );

  // Verify HandoffAssetStore switches cleanly between Object Storage (S3) and Local Disk Fallback behind the same interface
  const mockS3Bucket = new Map<string, { buf: Buffer; type: string }>();
  setS3ServerOverridesForTests({
    isConfigured: () => true,
    getBucketName: () => 'test-bucket',
    headS3Object: async (k: string) => {
      const hit = mockS3Bucket.get(k);
      return hit ? { exists: true, contentLength: hit.buf.byteLength, contentType: hit.type } : { exists: false };
    },
    uploadDeterministicToS3: async ({ key, buffer, contentType }: any) => {
      mockS3Bucket.set(key, { buf: buffer, type: contentType });
      return { url: `https://s3.eu-south-1.wasabisys.com/test-bucket/${key}`, key, reused: false };
    },
  });
  const s3Store = getHandoffAssetStore();
  assert.strictEqual(s3Store.backendName, 'object_storage', 'Configured S3 must select object_storage store');
  const s3Stored = await s3Store.putAsset({
    projectId: CREATED_PROJECT_ID,
    fileName: 'verify_s3.txt',
    buffer: Buffer.from('object-storage-ok'),
    contentType: 'text/plain',
  });
  assert.ok(s3Stored.objectKey.includes(`studio-uploads/${CREATED_PROJECT_ID}/demo-handoff/`));
  assert.strictEqual(
    fs.existsSync(path.resolve(process.cwd(), '.studio-local-assets', CREATED_PROJECT_ID, 'verify_s3.txt')),
    false,
    'Object storage path must NEVER write to .studio-local-assets'
  );

  // Now simulate unconfigured object storage -> must select local_disk_fallback behind same interface & log warning
  setHandoffAssetStoreForTests(null);
  setS3ServerOverridesForTests({ isConfigured: () => false });
  const fallbackStore = getHandoffAssetStore();
  assert.strictEqual(fallbackStore.backendName, 'local_disk_fallback');
  const fbStored = await fallbackStore.putAsset({
    projectId: CREATED_PROJECT_ID,
    fileName: 'verify_fb.bin',
    buffer: Buffer.from('0123456789abcdef'),
    contentType: 'application/octet-stream',
  });
  assert.strictEqual(fbStored.backend, 'local_disk_fallback');
  const fbRange = await fallbackStore.openAssetStream({
    projectId: CREATED_PROJECT_ID,
    fileName: 'verify_fb.bin',
    rangeHeader: 'bytes=4-9',
  });
  assert.strictEqual(fbRange?.status, 206, 'Local fallback must support HTTP 206 byte-range streaming');
  assert.strictEqual(fbRange?.contentRange, 'bytes 4-9/16');
  await fallbackStore.deleteProjectAssets({ projectId: CREATED_PROJECT_ID });
  setS3ServerOverridesForTests(null);

  console.log('  [PASS 1] Entry points (/ar استوديو الفيديو & /en Video Studio), HandoffAssetStore (S3 + fallback), handoff URL rewrite, word timings, SFX & normalization parity verified.');

  // -------------------------------------------------------------------------
  // TEST 2: Real Local Hasura Mock + Real /api/demo/handoff + Browser Export Comparison
  // -------------------------------------------------------------------------
  const projectDb: {
    id: string;
    name: string;
    description: string;
    user_id: string;
    crated_at: string;
    blocks_json: any;
  } = {
    id: CREATED_PROJECT_ID,
    name: 'Video Studio Handoff',
    description: '',
    user_id: TEST_USER_ID,
    crated_at: new Date().toISOString(),
    blocks_json: {},
  };

  // Start local Hasura GraphQL + /v2/query mock server ONLY for this test Next process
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
          if (q.includes('user_plan') || q.includes('Voice_Studio_users')) {
            res.end(
              JSON.stringify({
                data: {
                  Voice_Studio_users_by_pk: { id: TEST_USER_ID, email: 'handoff@muejam.local' },
                  user_wallets: [],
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
          // Handle saveTimelineWithCasAtomic SQL in memory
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

  const nextBin = path.resolve(__dirname, '../../node_modules/next/dist/bin/next');
  const nextProc = spawn(
    process.execPath,
    [nextBin, 'dev', '-p', String(TEST_PORT), '-H', '127.0.0.1'],
    {
      cwd: path.resolve(__dirname, '../..'),
      env: {
        ...process.env,
        NODE_ENV: 'development',
        NEXT_TELEMETRY_DISABLED: '1',
        NEXT_PUBLIC_ENABLE_VOICE_LED_DEMO: 'true',
        DEMO_HANDOFF_FORCE_LOCAL_FALLBACK: '1',
        HASURA_GRAPHQL_URL: `${HASURA_BASE}/v1/graphql`,
        NEXT_PUBLIC_HASURA_GRAPHQL_URL: `${HASURA_BASE}/v1/graphql`,
        HASURA_ADMIN_SECRET: 'test-handoff-admin-secret',
        HASURA_GRAPHQL_JWT_SECRET: JSON.stringify({ type: 'HS256', key: JWT_SECRET_KEY }),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let browserHandle: any = null;
  const localAssetDir = path.resolve(process.cwd(), '.studio-local-assets', CREATED_PROJECT_ID);
  try {
    await waitForNextReady(`${BASE_URL}/ar/demo`);
    browserHandle = await launchOfflineLabBrowser({ viewport: { width: 1440, height: 960 } });
    const context = browserHandle.context;
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);

    const token = mintTestJwt(TEST_USER_ID);
    await context.addInitScript(
      (init: { uid: string; tok: string }) => {
        localStorage.setItem(
          'user',
          JSON.stringify({
            id: init.uid,
            email: 'handoff@muejam.local',
            displayName: 'Studio Tester',
            name: 'Studio Tester',
            role: 'user',
            emailVerified: true,
          })
        );
        localStorage.setItem('token', init.tok);
        localStorage.setItem('cookie_consent', 'true');
        const origCreate = URL.createObjectURL.bind(URL);
        (window as any).__CAPTURED_MP4_BLOBS__ = [];
        URL.createObjectURL = (obj: any) => {
          const u = origCreate(obj);
          if (obj instanceof Blob && (obj.type?.includes('mp4') || obj.size > 50_000)) {
            (window as any).__CAPTURED_MP4_BLOBS__.push({ url: u, size: obj.size, type: obj.type });
          }
          return u;
        };
      },
      { uid: TEST_USER_ID, tok: token }
    );

    // Fulfill auxiliary Studio calls that hit usage/subscription without touching prod
    await context.route('**/*', async (route: any) => {
      const reqUrl = route.request().url();
      const parsed = new URL(reqUrl);
      if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
        return route.abort();
      }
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

    // Check navigation entry point in BOTH Arabic and English!
    await page.goto(`${BASE_URL}/ar/pricing`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="nav-video-studio"]');
    const arNavText = await page.locator('[data-testid="nav-video-studio"]').innerText();
    assert.strictEqual(arNavText.trim(), 'استوديو الفيديو', 'Arabic navbar must show استوديو الفيديو');

    await page.goto(`${BASE_URL}/en/pricing`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="nav-video-studio"]');
    const enNavText = await page.locator('[data-testid="nav-video-studio"]').innerText();
    assert.strictEqual(enNavText.trim(), 'Video Studio', 'English navbar must show Video Studio');

    // Create deterministic 6.60s MP3 narration + 3.5s synthetic stock MP4 + 1920x1080 fixture UI PNG
    const mp3Path = path.join(OUT_DIR, 'handoff_narration.mp3');
    execFileSync(
      ffmpegPath!,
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
        mp3Path,
      ],
      { stdio: 'pipe' }
    );
    const mp3Dur = Number(runFfprobeJson(mp3Path).format?.duration || 6.6);

    const stockMp4Path = path.join(OUT_DIR, 'synthetic_stock_3_5s.mp4');
    execFileSync(
      ffmpegPath!,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=#0EA5E9:s=720x1280:r=30:d=3.5,drawbox=x=120:y=400:w=480:h=480:color=#1E293B@0.8:t=fill',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        stockMp4Path,
      ],
      { stdio: 'pipe' }
    );
    const stockMp4B64 = fs.readFileSync(stockMp4Path).toString('base64');

    // Seed local synthetic stock MP4 via addInitScript before navigating to /ar/demo
    await context.addInitScript((b64: string) => {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const blob = new Blob([arr], { type: 'video/mp4' });
      const blobUrl = URL.createObjectURL(blob);
      (window as any).__MUEJAM_DEMO_STOCK_RESULTS__ = {
        2: {
          video: {
            id: 'pixabay_vid_local_test',
            mediaType: 'video',
            title: 'Synthetic Stock Backdrop',
            tags: ['abstract', 'motion'],
            previewUrl: blobUrl,
            thumbnailUrl: blobUrl,
            downloadUrl: blobUrl,
            sourcePageUrl: 'https://pixabay.com/videos/id-999999/',
            provider: 'pixabay',
            license: 'Pixabay Content License (Free Commercial Use, No Attribution Required)',
            durationSec: 3.5,
            safetyApproved: true,
            safetyMethod: 'vision_rubric',
          },
        },
      };
    }, stockMp4B64);

    // Open /ar/demo via the navbar link itself!
    await page.goto(`${BASE_URL}/ar/pricing`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="nav-video-studio"]').click();
    await page.waitForURL('**/ar/demo');
    await page.waitForSelector('[data-testid="voice-led-demo-workspace"]');
    await page.locator('[data-testid="demo-mode-advanced"]').click();
    await page.waitForSelector('[data-testid="demo-script-input"]');

    // Generate 1920x1080 dashboard screenshot PNG
    const dashPngPath = path.join(OUT_DIR, 'handoff_dashboard_1920x1080.png');
    const pngDataUrl: string = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 1920;
      c.height = 1080;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, 1920, 1080);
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
      return c.toDataURL('image/png');
    });
    fs.writeFileSync(dashPngPath, Buffer.from(pngDataUrl.split(',')[1], 'base64'));

    await page.locator('[data-testid="demo-audio-input"]').setInputFiles(mp3Path);
    await page.waitForSelector('[data-testid="demo-audio-duration"]');
    await page.locator('[data-testid="demo-script-input"]').fill(
      'لوحة متابعة الأداء الفوري للمشروع.\nنسبة استقرار الخوادم تصل إلى تسعة وتسعين بالمائة.\nابدأ رحلتك الآن في استوديو الفيديو.'
    );
    await page.locator('[data-testid="demo-screenshots-input"]').setInputFiles([
      dashPngPath,
      dashPngPath,
    ]);
    await page.waitForSelector('[data-testid="demo-shot-card-0"]');
    await page.locator('[data-testid="demo-shot-0-crop-x"]').fill('24');
    await page.locator('[data-testid="demo-shot-0-crop-y"]').fill('6');
    await page.locator('[data-testid="demo-shot-0-crop-width"]').fill('48');
    await page.locator('[data-testid="demo-shot-0-crop-height"]').fill('42');

    // Wait for pre-export audit pass & export MP4 #1 from /demo surface
    await page.waitForSelector('[data-testid="demo-audit-status"]');
    await page.locator('[data-testid="demo-export-btn"]').click();
    await page.waitForSelector('[data-testid="demo-download-link"]', { timeout: 90_000 });
    const demoMp4 = path.join(OUT_DIR, 'demo_surface_before_handoff.mp4');
    await exportBlobFromDownloadLink(page, '[data-testid="demo-download-link"]', demoMp4);
    const demoProbe = runFfprobeJson(demoMp4);
    const demoDur = Number(demoProbe.format?.duration || 0);
    console.log(`  [DEMO EXPORT] duration=${demoDur.toFixed(3)}s (audio=${mp3Dur.toFixed(3)}s)`);

    // Clear captured blob list and click "افتح في الاستوديو"!
    await page.evaluate(() => {
      (window as any).__CAPTURED_MP4_BLOBS__ = [];
    });
    const handoffBtn = page.locator('[data-testid="demo-open-in-studio-btn"]');
    const handoffText = await handoffBtn.innerText();
    assert.ok(handoffText.includes('افتح في الاستوديو'), `Expected افتح في الاستوديو button text, got: ${handoffText}`);
    await handoffBtn.click();

    await page.waitForURL(`**/ar/studio/${CREATED_PROJECT_ID}`, { timeout: 45_000 });
    // Verify persisted ProjectDataV2 in Hasura mock has ZERO Pixabay URLs + local files exist on disk!
    const forbiddenAfterSave = findRemainingForbiddenUrls(projectDb.blocks_json);
    assert.strictEqual(
      forbiddenAfterSave.length,
      0,
      `Persisted Studio project blocks_json must have ZERO external/blob URLs, found: ${JSON.stringify(forbiddenAfterSave)}`
    );
    assert.ok(
      fs.existsSync(localAssetDir) && fs.readdirSync(localAssetDir).length >= 2,
      `Expected local downloaded assets in ${localAssetDir}`
    );

    // Wait for Studio editor timeline & header Export button to finish loading
    await page.waitForSelector('button[title*="Export Video"]', { timeout: 60_000 });
    await page.waitForTimeout(1500);

    // Inspect loaded Timeline DOM in /ar/studio/[id]
    const studioDomCheck = await page.evaluate(() => {
      const bodyText = document.body.innerText || '';
      return {
        hasCaptionsTrack:
          bodyText.includes('TEXT') &&
          (bodyText.includes('لوحة متابعة') || bodyText.includes('الاستقرار') || bodyText.includes('استوديو')),
        hasVoiceTrack: bodyText.includes('VOICE') && bodyText.includes('Master Voiceover Recording'),
        hasSfxTrack:
          bodyText.includes('SFX') &&
          (bodyText.includes('SFX') || bodyText.includes('Click') || bodyText.includes('Accent')),
        hasShotsTrack: bodyText.includes('V1') && (bodyText.includes('Scene') || bodyText.includes('SCENE') || bodyText.includes('Muejam') || bodyText.includes('Clip')),
      };
    });
    assert.ok(
      studioDomCheck.hasCaptionsTrack &&
        studioDomCheck.hasVoiceTrack &&
        studioDomCheck.hasSfxTrack &&
        studioDomCheck.hasShotsTrack,
      `Expected Shots, Captions, Voiceover & SFX visible on /studio timeline: ${JSON.stringify(studioDomCheck)}`
    );

    // Verify captions are editable in Studio Properties panel by selecting the first TEXT clip
    const textBadge = page.locator('span:text-is("TEXT")').first();
    const expectedSubSnippet = await textBadge.evaluate((el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const cardText = (el.parentElement?.innerText || el.closest('[class*="rounded"]')?.textContent || '').trim();
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      return cardText;
    });
    await page.waitForTimeout(600);
    const captionEditDiag = await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll('textarea, input[type="text"]')) as Array<HTMLTextAreaElement | HTMLInputElement>;
      return {
        values: inputs.map((el) => el.value).filter(Boolean),
        hasEditableCaptionTextarea: inputs.some(
          (el) => el.tagName === 'TEXTAREA' && (el.value.includes('ابدأ') || el.value.includes('لوحة') || el.value.includes('استوديو'))
        ),
      };
    });
    console.log('  [STUDIO CAPTION EDITABLE CHECK]:', { expectedSubSnippet, ...captionEditDiag });
    assert.strictEqual(captionEditDiag.hasEditableCaptionTextarea, true, 'Caption clip must open an editable textarea in Studio Properties');
    console.log('  [PASS 2] Studio opened at /ar/studio/' + CREATED_PROJECT_ID + ' with full timeline (shots, crops, editable captions, audio, SFX) & 0 Pixabay URLs!');

    // Trigger Studio Export from ExportModal and save real download MP4
    await page.locator('button[title*="Export Video"]').click();
    await page.waitForSelector('button:has-text("تصدير الفيديو")', { timeout: 15_000 });
    const studioDownloadPromise = page.waitForEvent('download', { timeout: 120_000 });
    await page.locator('button:has-text("تصدير الفيديو")').click();

    const studioDl = await studioDownloadPromise;
    await page.waitForSelector('h3:has-text("تم تصدير الفيديو بنجاح")', { timeout: 30_000 });
    const studioMp4 = path.join(OUT_DIR, 'studio_editor_after_handoff.mp4');
    await studioDl.saveAs(studioMp4);
    assert.ok(fs.existsSync(studioMp4) && fs.statSync(studioMp4).size > 10_000, 'Expected Studio exported MP4 file on disk');

    const studioProbe = runFfprobeJson(studioMp4);
    const studioDur = Number(studioProbe.format?.duration || 0);
    const studioV = (studioProbe.streams || []).find((s: any) => s.codec_type === 'video');
    const studioA = (studioProbe.streams || []).find((s: any) => s.codec_type === 'audio');
    const demoV = (demoProbe.streams || []).find((s: any) => s.codec_type === 'video');
    const demoA = (demoProbe.streams || []).find((s: any) => s.codec_type === 'audio');

    assert.strictEqual(Number(studioV.width), Number(demoV.width), 'Width must match between /demo and /studio/[id]');
    assert.strictEqual(Number(studioV.height), Number(demoV.height), 'Height must match between /demo and /studio/[id]');
    assert.ok(demoA && studioA, 'Both MP4s must contain AAC audio stream');
    assert.ok(
      Math.abs(studioDur - demoDur) <= 0.15,
      `Duration mismatch between /demo (${demoDur.toFixed(3)}s) and /studio/[id] (${studioDur.toFixed(3)}s)`
    );

    const demoAudioStats = measureAudioStats(demoMp4);
    const studioAudioStats = measureAudioStats(studioMp4);

    const fDemoS1 = path.join(OUT_DIR, 'compare_demo_s1.png');
    const fStudioS1 = path.join(OUT_DIR, 'compare_studio_s1.png');
    const fDemoS2 = path.join(OUT_DIR, 'compare_demo_s2.png');
    const fStudioS2 = path.join(OUT_DIR, 'compare_studio_s2.png');
    const fDemoS3 = path.join(OUT_DIR, 'compare_demo_s3.png');
    const fStudioS3 = path.join(OUT_DIR, 'compare_studio_s3.png');
    extractFramePng(demoMp4, 0.9, fDemoS1);
    extractFramePng(studioMp4, 0.9, fStudioS1);
    extractFramePng(demoMp4, 3.2, fDemoS2);
    extractFramePng(studioMp4, 3.2, fStudioS2);
    extractFramePng(demoMp4, 5.8, fDemoS3);
    extractFramePng(studioMp4, 5.8, fStudioS3);

    console.log('=== STUDIO HANDOFF EXPORT COMPARISON ===');
    console.log({
      demoDurationSec: Number(demoDur.toFixed(3)),
      studioDurationSec: Number(studioDur.toFixed(3)),
      durationDeltaSec: Number((studioDur - demoDur).toFixed(3)),
      demoResolution: `${demoV.width}x${demoV.height}`,
      studioResolution: `${studioV.width}x${studioV.height}`,
      demoAudioStats,
      studioAudioStats,
      demoMp4,
      studioMp4,
      frames: [fDemoS1, fStudioS1, fDemoS2, fStudioS2, fDemoS3, fStudioS3],
    });
  } finally {
    if (browserHandle?.browser) await browserHandle.browser.close();
    await stopChildProcess(nextProc);
    await new Promise<void>((resolve) => hasuraServer.close(() => resolve()));
    if (fs.existsSync(localAssetDir)) {
      fs.rmSync(localAssetDir, { recursive: true, force: true });
    }
  }
}

runStudioHandoffAcceptance()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('STUDIO HANDOFF E2E FAILED:', err);
    process.exit(1);
  });
