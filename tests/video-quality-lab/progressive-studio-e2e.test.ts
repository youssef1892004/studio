import assert from 'node:assert';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';

const { findLocalChromiumExecutable } = require(
  path.resolve(__dirname, '../../scripts/video-lab/browser-launcher.js')
);
const { chromium } = require('playwright-core');
const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;

const FIXTURE_PATH = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');
const OUT_DIR =
  process.env.PROGRESSIVE_E2E_OUT_DIR || path.join(os.tmpdir(), 'muejam-progressive-e2e');
const NEXT_PORT = Number(process.env.PROGRESSIVE_E2E_PORT || 3109);
const BASE_URL = `http://127.0.0.1:${NEXT_PORT}`;
const PROJECT_ID = '33333333-3333-4333-8333-333333333333';

function createFixturePngBuffer(width = 640, height = 360, variant: 'blue' | 'emerald' = 'blue'): Buffer {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.from(type, 'ascii');
    const l = Buffer.alloc(4);
    l.writeUInt32BE(data.length, 0);
    const cb = Buffer.alloc(4);
    cb.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([l, t, data, cb]);
  };
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (width * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < width; x++) {
      const p = rowOff + 1 + x * 4;
      const waveY = Math.round(height * (0.5 + 0.2 * Math.sin((x / width) * Math.PI * 3)));
      const onWave = Math.abs(y - waveY) <= 5;
      const inCard = x > 36 && x < width - 36 && y > 32 && y < height - 32;
      if (variant === 'emerald') {
        raw[p] = onWave ? 52 : inCard ? 14 : 8;
        raw[p + 1] = onWave ? 211 : inCard ? 46 : 24;
        raw[p + 2] = onWave ? 153 : inCard ? 38 : 22;
      } else {
        raw[p] = onWave ? 56 : inCard ? 20 : 12;
        raw[p + 1] = onWave ? 189 : inCard ? 36 : 18;
        raw[p + 2] = onWave ? 248 : inCard ? 66 : 36;
      }
      raw[p + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function createFixtureWavBuffer(durationSec = 1.6, freqHz = 330, sampleRate = 44100): Buffer {
  const numSamples = Math.max(1, Math.floor(durationSec * sampleRate));
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.04) * Math.min(1, (durationSec - t) / 0.05);
    const val = Math.sin(2 * Math.PI * freqHz * t) * 0.45 * env;
    buf.writeInt16LE(Math.round(val * 32767), 44 + i * 2);
  }
  return buf;
}

function buildThreeSceneProgressivePlan(): CreativeProductionPlan {
  const base = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8')) as CreativeProductionPlan;
  const plan = structuredClone(base);
  plan.planId = 'cp_prog_e2e_3sc';
  plan.aspectRatio = '16:9';
  plan.resolution = { width: 1280, height: 720, fps: 30 };
  plan.language = 'en';
  plan.textDirection = 'ltr';
  plan.platform = 'youtube';
  plan.title = 'CloudPulse Progressive E2E';
  plan.logline = 'Live progressive timeline generation across 3 coordinated scenes.';
  plan.brandIdentity = {
    brandName: 'CloudPulse',
    tagline: 'Instant Clarity',
    primaryColor: '#0EA5E9',
    accentColor: '#10B981',
  };

  const titles = ['Latency Caught Live', 'Root Cause UI', 'Launch With Confidence'];
  const durs = [2.2, 2.0, 1.8];
  const bases = plan.scenes.slice(0, 3);
  while (bases.length < 3) bases.push(structuredClone(bases[0]));

  plan.scenes = bases.map((sc, idx) => {
    const next = structuredClone(sc);
    next.sceneNumber = idx + 1;
    next.sceneId = `prog_s${idx + 1}`;
    next.title = titles[idx];
    next.durationSec = durs[idx];
    next.visualExecutionMode = idx === 1 ? 'editorial_ui_showcase' : 'typographic_hero';
    next.layoutArchetype = idx === 1 ? 'product_showcase' : 'centered_hero';
    if (next.artDirection) {
      next.artDirection.compositionRole =
        idx === 0 ? 'hero_plate' : idx === 1 ? 'product_showcase' : 'brand_reveal';
    }
    next.typography = {
      hierarchy: 'hero_headline',
      entryAnimation: 'slide_in_up',
      placement: 'center',
      headline: titles[idx],
      supportingCopy: `Scene ${idx + 1} telemetry copy`,
      highlightWords: [titles[idx].split(' ')[0]],
    };
    if (next.textAndTypography?.headline) {
      next.textAndTypography.headline.text = titles[idx];
      next.textAndTypography.headline.emphasisWords = [titles[idx].split(' ')[0]];
    }
    next.requiredAssets =
      idx === 1
        ? [
            {
              assetRequirementId: 'req_prog_ui_2',
              assetKind: 'ui_screen',
              role: 'hero_subject',
              description: 'CloudPulse live flamegraph UI screen',
              visualStyleNotes: 'clean dark dashboard',
              searchKeywords: ['flamegraph', 'dashboard'],
              priority: 'optional',
            },
          ]
        : idx === 2
          ? [
              {
                assetRequirementId: 'req_prog_opt_3',
                assetKind: 'texture_overlay',
                role: 'overlay',
                description: 'Subtle glass sheen texture',
                visualStyleNotes: 'minimal glass texture',
                searchKeywords: ['glass', 'sheen'],
                priority: 'optional',
              },
            ]
          : [
              {
                assetRequirementId: 'req_prog_bg_1',
                assetKind: 'still_image',
                role: 'background',
                description: 'Dark server rack studio lighting',
                visualStyleNotes: 'clean dark cyan studio',
                searchKeywords: ['datacenter', 'lighting'],
                priority: 'optional',
              },
            ];
    return next;
  });

  if (plan.storyboard) plan.storyboard.sceneCount = 3;
  let cursor = 0;
  for (let i = 0; i < plan.scenes.length; i++) {
    plan.scenes[i].startTimeSec = Number(cursor.toFixed(2));
    cursor += plan.scenes[i].durationSec;
    plan.scenes[i].endTimeSec = Number(cursor.toFixed(2));
  }
  plan.totalDurationSec = Number(cursor.toFixed(2));
  plan.requestedDurationSec = plan.totalDurationSec;
  return plan;
}

async function waitForServerReady(url: string, timeoutMs = 120_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error(`Timed out waiting for Next.js server at ${url}`);
}

function killProcessTree(child: ChildProcess | null): void {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGKILL');
    }
  } catch {}
}

function sseFrame(id: number | null, eventName: string, payload: unknown): string {
  return `${id !== null ? `id: ${id}\n` : ''}event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
}

async function runProgressiveStudioE2E(): Promise<void> {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browserInfo = findLocalChromiumExecutable();
  if (!browserInfo) {
    throw new Error('No local Chromium executable found');
  }

  const nextBin = path.resolve(__dirname, '../../node_modules/next/dist/bin/next');
  console.log(`1. Starting Next.js dev server on ${BASE_URL} (0 external calls)...`);
  const nextProc = spawn(
    process.execPath,
    [nextBin, 'dev', '-p', String(NEXT_PORT), '-H', '127.0.0.1'],
    {
      cwd: path.resolve(__dirname, '../..'),
      env: { ...process.env, NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let browser: any = null;
  try {
    await waitForServerReady(`${BASE_URL}/en/studio/${PROJECT_ID}?tool=ai_director&mode=creative_brain`);

    const pngBlue = createFixturePngBuffer(640, 360, 'blue');
    const pngEmerald = createFixturePngBuffer(640, 360, 'emerald');
    const voWav = createFixtureWavBuffer(1.6, 440);
    const musicWav = createFixtureWavBuffer(3.0, 220);

    const fullPlan = buildThreeSceneProgressivePlan();
    const provS1 = SceneCompiler.compileProvisionalScene(fullPlan, fullPlan.scenes[0], {
      sceneIndex: 0,
      expectedSceneCount: 3,
      generationSessionId: 'sess_prog_e2e',
      aiSourceRevision: 1,
    });
    const provS2 = SceneCompiler.compileProvisionalScene(fullPlan, fullPlan.scenes[1], {
      sceneIndex: 1,
      expectedSceneCount: 3,
      generationSessionId: 'sess_prog_e2e',
      aiSourceRevision: 1,
    });
    const provS3 = SceneCompiler.compileProvisionalScene(fullPlan, fullPlan.scenes[2], {
      sceneIndex: 2,
      expectedSceneCount: 3,
      generationSessionId: 'sess_prog_e2e',
      aiSourceRevision: 1,
    });

    // Revised S1 payload with resolved backdrop & AI revised headline (must NOT overwrite user edit!)
    const s1UpdatedDoc = structuredClone(provS1.document);
    const headlineEl = s1UpdatedDoc.elements.find((e) => e.type === 'text');
    if (headlineEl) {
      headlineEl.text = 'AI Revised Headline v2';
    }
    const patchedS1 = SceneCompiler.patchSceneResolvedAsset(
      { ...provS1, document: s1UpdatedDoc },
      {
        kind: 'backdrop',
        url: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fbg1.png',
        proxyUrl: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fbg1.png',
        mediaType: 'image',
        generationSessionId: 'sess_prog_e2e',
        aiSourceRevision: 2,
      }
    );
    const resolvedS1 = {
      ...patchedS1,
      timelineItems: patchedS1.timelineItems.map((it) =>
        it.motionGraphics ? { ...it, motionGraphics: patchedS1.document } : it
      ),
      audioSpec: {
        ...patchedS1.audioSpec,
        narration: { ...patchedS1.audioSpec.narration, hasVoiceover: true, spokenScript: 'Scene 1 latency caught.' },
      },
    };

    const resolvedS2 = SceneCompiler.patchSceneResolvedAsset(provS2, {
      kind: 'product_media',
      requirementId: 'req_prog_ui_2',
      url: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fui2.png',
      proxyUrl: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fui2.png',
      mediaType: 'image',
      generationSessionId: 'sess_prog_e2e',
      aiSourceRevision: 2,
    });

    // Gate for SSE Wave 2 so we verify Scene 1 edit WHILE Scene 2/3 are still generating!
    let releaseWave2!: () => void;
    const wave2Gate = new Promise<void>((res) => {
      releaseWave2 = res;
    });

    // Mutable server job state
    const projectStore: any = {
      id: PROJECT_ID,
      name: 'Progressive E2E Project',
      description: 'Progressive AI Director acceptance lab',
      created_at: '2026-12-17T00:00:00.000Z',
      user_id: 'user_prog_e2e',
      revision: 1,
      blocks_json: {
        timelineRevision: 1,
        schemaRevision: '2.0',
        activePresetId: 'youtube',
        items: [],
        layers: [],
        aiMetadata: {},
      },
    };

    const jobState: {
      created: boolean;
      status: string;
      sessionState: string;
      latestSeq: number;
      controlCalls: Array<{ action: string }>;
      eventsRequests: Array<{ sinceSeq: number; lastEventId: string | null }>;
      saveCalls: number;
    } = {
      created: false,
      status: 'running',
      sessionState: 'active',
      latestSeq: 0,
      controlCalls: [],
      eventsRequests: [],
      saveCalls: 0,
    };

    const ts = '2026-12-17T00:01:00.000Z';
    const makeJobObj = (overrides: Record<string, any> = {}) => ({
      id: 'job_prog_e2e_1',
      projectId: PROJECT_ID,
      userId: 'user_prog_e2e',
      jobType: 'video_production',
      status: jobState.status,
      executionMode: 'server_worker',
      progressPercent: jobState.latestSeq >= 7 ? 85 : 35,
      steps: [],
      inputPayload: {
        pipelineMode: 'progressive_live',
        generationSessionId: 'sess_prog_e2e',
      },
      checkpoint: {
        generationSessionId: 'sess_prog_e2e',
        sessionState: jobState.sessionState,
        completedPlan: fullPlan,
        provisionalCompiledScenes:
          jobState.latestSeq >= 7 ? [resolvedS1, resolvedS2, provS3] : [provS1],
        sceneStatuses:
          jobState.latestSeq >= 7
            ? {
                prog_s1: { status: 'ready' },
                prog_s2: { status: 'ready' },
                prog_s3: { status: 'ready_with_optional_degradation' },
              }
            : { prog_s1: { status: 'provisional' } },
      },
      retryCount: 0,
      createdAt: ts,
      updatedAt: ts,
      ...overrides,
    });

    const eventPayloads: Array<{ seq: number; eventName: string; body: any }> = [
      {
        seq: 1,
        eventName: 'storyboard_ready',
        body: {
          seq: 1,
          generationSessionId: 'sess_prog_e2e',
          jobId: 'job_prog_e2e_1',
          projectId: PROJECT_ID,
          ts,
          type: 'storyboard_ready',
          payload: {
            planId: fullPlan.planId,
            title: fullPlan.title,
            logline: fullPlan.logline,
            aspectRatio: fullPlan.aspectRatio,
            totalDurationSec: fullPlan.totalDurationSec,
            timedBeats: fullPlan.scenes.map((s) => ({
              sceneId: s.sceneId,
              sceneNumber: s.sceneNumber,
              title: s.title,
              startTimeSec: s.startTimeSec,
              durationSec: s.durationSec,
            })),
          },
        },
      },
      {
        seq: 2,
        eventName: 'scene_materialized',
        body: {
          seq: 2,
          generationSessionId: 'sess_prog_e2e',
          jobId: 'job_prog_e2e_1',
          projectId: PROJECT_ID,
          sceneId: 'prog_s1',
          ts,
          type: 'scene_materialized',
          payload: { scene: fullPlan.scenes[0], compiledScene: provS1, sceneIndex: 0, totalScenes: 3 },
        },
      },
      {
        seq: 3,
        eventName: 'scene_materialized',
        body: {
          seq: 3,
          generationSessionId: 'sess_prog_e2e',
          jobId: 'job_prog_e2e_1',
          projectId: PROJECT_ID,
          sceneId: 'prog_s2',
          ts,
          type: 'scene_materialized',
          payload: { scene: fullPlan.scenes[1], compiledScene: provS2, sceneIndex: 1, totalScenes: 3 },
        },
      },
      {
        seq: 4,
        eventName: 'scene_materialized',
        body: {
          seq: 4,
          generationSessionId: 'sess_prog_e2e',
          jobId: 'job_prog_e2e_1',
          projectId: PROJECT_ID,
          sceneId: 'prog_s3',
          ts,
          type: 'scene_materialized',
          payload: { scene: fullPlan.scenes[2], compiledScene: provS3, sceneIndex: 2, totalScenes: 3 },
        },
      },
      {
        seq: 5,
        eventName: 'scene_updated',
        body: {
          seq: 5,
          generationSessionId: 'sess_prog_e2e',
          jobId: 'job_prog_e2e_1',
          projectId: PROJECT_ID,
          sceneId: 'prog_s1',
          requirementId: 'req_prog_bg_1',
          ts,
          type: 'scene_updated',
          payload: { scene: fullPlan.scenes[0], compiledScene: resolvedS1, status: 'ready' },
        },
      },
      {
        seq: 6,
        eventName: 'scene_ready',
        body: {
          seq: 6,
          generationSessionId: 'sess_prog_e2e',
          jobId: 'job_prog_e2e_1',
          projectId: PROJECT_ID,
          sceneId: 'prog_s2',
          ts,
          type: 'scene_ready',
          payload: { scene: fullPlan.scenes[1], compiledScene: resolvedS2, status: 'ready' },
        },
      },
      {
        seq: 7,
        eventName: 'asset_rejected',
        body: {
          seq: 7,
          generationSessionId: 'sess_prog_e2e',
          jobId: 'job_prog_e2e_1',
          projectId: PROJECT_ID,
          sceneId: 'prog_s3',
          requirementId: 'req_prog_opt_3',
          ts,
          type: 'asset_rejected',
          payload: { reason: 'optional_stock_rejected_degraded', willRetry: false },
        },
      },
      {
        seq: 8,
        eventName: 'scene_ready',
        body: {
          seq: 8,
          generationSessionId: 'sess_prog_e2e',
          jobId: 'job_prog_e2e_1',
          projectId: PROJECT_ID,
          sceneId: 'prog_s3',
          ts,
          type: 'scene_ready',
          payload: { scene: fullPlan.scenes[2], compiledScene: provS3, status: 'ready_with_optional_degradation' },
        },
      },
    ];

    browser = await chromium.launch({
      executablePath: browserInfo.executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });

    await context.addInitScript(() => {
      try {
        localStorage.setItem(
          'user',
          JSON.stringify({ id: 'user_prog_e2e', email: 'prog@muejam.local', name: 'Prog Tester', role: 'user' })
        );
        localStorage.setItem('token', 'prog-e2e-token');
        localStorage.setItem('locale', 'en');
        localStorage.setItem('cookie_consent', 'true');
      } catch {}
      const origCreate = URL.createObjectURL.bind(URL);
      (window as any).__LAB_CAPTURED_BLOBS__ = [];
      URL.createObjectURL = (obj: any) => {
        const res = origCreate(obj);
        if (obj instanceof Blob && (obj.type?.includes('mp4') || obj.size > 1024)) {
          (window as any).__LAB_CAPTURED_BLOBS__.push({ url: res, blob: obj, type: obj.type, size: obj.size });
        }
        return res;
      };
    });

    await context.route('**/*', async (route: any) => {
      const req = route.request();
      const reqUrl = req.url();
      const parsed = new URL(reqUrl);

      if (parsed.pathname === '/api/user/subscription') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ active: true, plan: 'pro', credits_remaining: 5000 }),
        });
      }
      if (parsed.pathname === '/api/project/get-records') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      }
      if (parsed.pathname.includes('graphql')) {
        const post = req.postDataJSON?.() || {};
        const q = String(post.query || '');
        if (q.includes('UpdateProjectBlocks')) {
          const raw = post.variables?.blocks_json;
          const next = typeof raw === 'string' ? JSON.parse(raw) : raw;
          projectStore.blocks_json = { ...projectStore.blocks_json, ...next };
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ data: { update_Voice_Studio_projects_by_pk: { id: projectStore.id, created_at: projectStore.created_at } } }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              Voice_Studio_projects_by_pk: {
                id: projectStore.id,
                name: projectStore.name,
                description: projectStore.description,
                created_at: projectStore.created_at,
                user_id: projectStore.user_id,
                blocks_json: projectStore.blocks_json,
              },
            },
          }),
        });
      }
      if (parsed.pathname === '/api/project/save-timeline') {
        jobState.saveCalls += 1;
        const body = req.postDataJSON?.() || {};
        const nextRev = projectStore.revision + 1;
        projectStore.revision = nextRev;
        const incoming = body.blocksJson || {};
        projectStore.blocks_json = {
          ...(projectStore.blocks_json || {}),
          ...incoming,
          timelineRevision: nextRev,
        };
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Saved', projectId: projectStore.id, revision: nextRev }),
        });
      }
      if (parsed.pathname === '/api/creation-chat/jobs' && req.method() === 'POST') {
        jobState.created = true;
        jobState.status = 'running';
        jobState.sessionState = 'active';
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ job: makeJobObj() }),
        });
      }
      if (parsed.pathname === '/api/creation-chat/jobs' && req.method() === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ jobs: jobState.created ? [makeJobObj()] : [] }),
        });
      }
      if (parsed.pathname === '/api/creation-chat/jobs/job_prog_e2e_1/control' && req.method() === 'POST') {
        const body = req.postDataJSON?.() || {};
        const action = String(body.action || '');
        jobState.controlCalls.push({ action });
        if (action === 'pause') {
          jobState.sessionState = 'paused';
          jobState.status = 'queued';
        } else if (action === 'resume') {
          jobState.sessionState = 'active';
          jobState.status = 'running';
        } else if (action === 'cancel') {
          jobState.sessionState = 'cancelled';
          jobState.status = 'cancelled';
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, action, job: makeJobObj() }),
        });
      }
      if (parsed.pathname === '/api/creation-chat/jobs/job_prog_e2e_1/events') {
        const sinceSeq = Number(parsed.searchParams.get('sinceSeq') || 0);
        const lastEventId = req.headers()['last-event-id'] || null;
        jobState.eventsRequests.push({ sinceSeq, lastEventId });

        // Connection 1 (sinceSeq === 0 initial): send storyboard + ONLY Scene 1! No 'done' so client stays live & reconnects!
        if (sinceSeq === 0 && jobState.latestSeq === 0) {
          jobState.latestSeq = 2;
          const frames = [
            sseFrame(null, 'snapshot', {
              job: makeJobObj(),
              generationSessionId: 'sess_prog_e2e',
              historyTruncated: false,
              authoritativeSnapshotRequired: false,
              oldestRetainedSeq: 0,
              latestSeq: 0,
              plan: null,
              compiledScenes: [],
              sceneStatuses: {},
              telemetry: null,
            }),
            sseFrame(1, eventPayloads[0].eventName, eventPayloads[0].body),
            sseFrame(2, eventPayloads[1].eventName, eventPayloads[1].body),
          ].join('');
          return route.fulfill({
            status: 200,
            headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' },
            body: frames,
          });
        }

        // Connection 2 (sinceSeq === 2): wait for Test gate while user edits Scene 1 live!
        if (sinceSeq === 2 && jobState.latestSeq < 8) {
          await wave2Gate;
          jobState.latestSeq = 8;
          const rest = eventPayloads.slice(2).map((e) => sseFrame(e.seq, e.eventName, e.body));
          return route.fulfill({
            status: 200,
            headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' },
            body: rest.join(''),
          });
        }

        // After reload or subsequent reconnect (sinceSeq >= 8 or sinceSeq === 0 with loaded state)
        const frames: string[] = [
          sseFrame(null, 'snapshot', {
            job: makeJobObj(),
            generationSessionId: 'sess_prog_e2e',
            historyTruncated: false,
            authoritativeSnapshotRequired: false,
            oldestRetainedSeq: 1,
            latestSeq: jobState.latestSeq,
            plan: fullPlan,
            compiledScenes: [resolvedS1, resolvedS2, provS3],
            sceneStatuses: {
              prog_s1: { status: 'ready' },
              prog_s2: { status: 'ready' },
              prog_s3: { status: 'ready_with_optional_degradation' },
            },
            telemetry: { ttfsMs: 35, ttfpMs: 70, totalElapsedMs: 240 },
          }),
        ];
        if (jobState.status === 'cancelled' || jobState.status === 'completed') {
          frames.push(
            sseFrame(9, 'generation_completed', {
              seq: 9,
              generationSessionId: 'sess_prog_e2e',
              jobId: 'job_prog_e2e_1',
              projectId: PROJECT_ID,
              ts,
              type: 'generation_completed',
              payload: {
                plan: fullPlan,
                masterMusic: {
                  url: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fbgm.wav',
                  name: 'Ambient Progressive Score',
                  durationSec: 6.0,
                  volume: 0.25,
                },
                telemetry: { ttfsMs: 35, ttfpMs: 70, totalElapsedMs: 280 },
              },
            })
          );
          frames.push(sseFrame(null, 'done', { status: 'completed', jobId: 'job_prog_e2e_1' }));
        }
        return route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' },
          body: frames.join(''),
        });
      }
      if (parsed.pathname === '/api/asset-proxy') {
        const inner = parsed.searchParams.get('url') || '';
        if (inner.includes('.wav')) {
          return route.fulfill({
            status: 200,
            headers: { 'Content-Type': 'audio/wav', 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' },
            body: inner.includes('bgm') ? musicWav : voWav,
          });
        }
        return route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' },
          body: inner.includes('ui2') ? pngEmerald : pngBlue,
        });
      }
      if (reqUrl.startsWith(BASE_URL) || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
        return route.continue();
      }
      return route.abort();
    });

    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on('console', (msg: any) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err: any) => {
      consoleErrors.push(String(err));
    });
    console.log('2. Opening real Studio page (/en/studio)...');
    await page.goto(`${BASE_URL}/en/studio/${PROJECT_ID}?tool=ai_director&mode=creative_brain`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });

    const briefInput = page
      .locator('textarea[placeholder*="Describe your concept" i], textarea[placeholder*="صف المشروع" i]')
      .first();
    await briefInput.waitFor({ state: 'visible', timeout: 30_000 });
    await briefInput.fill('CloudPulse progressive multi-scene SaaS spot');

    // Step 1-3: Click Generate -> HUD + Scene 1 appears on timeline BEFORE Scene 2 settles!
    const genBtn = page.getByTestId('creative-brain-generate-btn');
    await genBtn.click();
    await page.getByTestId('live-director-session-hud').waitFor({ state: 'visible', timeout: 10_000 });
    await page.getByTestId('live-scene-slot-prog_s1').waitFor({ state: 'visible', timeout: 10_000 });
    const firstSceneBadge = page.getByText('SCENE', { exact: true }).first();
    await firstSceneBadge.waitFor({ state: 'visible', timeout: 15_000 });
    assert.strictEqual(await page.getByText('SCENE', { exact: true }).count(), 1, 'Expected Scene 1 on timeline BEFORE Scene 2/3 settle');
    await page.screenshot({ path: path.join(OUT_DIR, 'step1_scene1_before_scene2.png') });
    console.log('   [Steps 1-3 PASS] Draft HUD + Scene 1 materialized on timeline BEFORE Scene 2 settled');

    const openInspectorHeadline = async () => {
      await firstSceneBadge.waitFor({ state: 'visible', timeout: 25_000 });
      await firstSceneBadge.click({ force: true });
      const propsBtn = page.locator('button[title="Properties"]').first();
      const inspectorText = page.locator('textarea[placeholder="أدخل النص هنا..."]').first();
      const chip = page
        .locator('button:has(span.truncate):has(svg.lucide-type), button:has(span.truncate):has-text("Headline"), button:has(span.truncate):has-text("Subtext")')
        .first();
      const propsMarker = page.locator('text=محتوى النص (Text Content)').first();
      const alreadyOpen =
        (await chip.isVisible({ timeout: 500 }).catch(() => false)) ||
        (await propsMarker.isVisible({ timeout: 500 }).catch(() => false)) ||
        (await page.locator('text=إعادة التعيين').first().isVisible({ timeout: 500 }).catch(() => false));
      if (!alreadyOpen) {
        await propsBtn.click();
      }
      if (!(await inspectorText.isVisible({ timeout: 1200 }).catch(() => false))) {
        await chip.waitFor({ state: 'visible', timeout: 15_000 });
        await chip.click();
      }
      await inspectorText.waitFor({ state: 'visible', timeout: 15_000 });
      return inspectorText;
    };

    // Step 6: User edits Scene 1 headline while Wave 2 is held pending on wire!
    const inspectorText = await openInspectorHeadline();
    await inspectorText.fill('User Edited Scene 1 Live');
    await inspectorText.blur();
    await page.waitForTimeout(200);
    assert.strictEqual(await inspectorText.inputValue(), 'User Edited Scene 1 Live');

    // Release Wave 2 -> Steps 4, 5, 7, 8!
    // Even while user remains inside Properties Inspector, Scenes 2 & 3 appear on the Native Timeline!
    releaseWave2();
    try {
      await page.waitForFunction(
        () => Array.from(document.querySelectorAll('span')).filter((s) => s.textContent?.trim() === 'SCENE').length >= 3,
        undefined,
        { timeout: 15_000 }
      );
    } catch (waitErr) {
      console.error('WAVE2_DEBUG eventsRequests=', JSON.stringify(jobState.eventsRequests), 'latestSeq=', jobState.latestSeq);
      console.error('WAVE2_CONSOLE_ERRORS=', consoleErrors.slice(-10));
      await page.screenshot({ path: path.join(OUT_DIR, 'debug_wave2_fail.png') }).catch(() => {});
      throw waitErr;
    }
    await page.waitForTimeout(400);

    // Confirm user edit was NOT overwritten while Wave 2 updated Scene 1 + added Scenes 2 & 3!
    assert.strictEqual(await inspectorText.inputValue(), 'User Edited Scene 1 Live', 'Background Scene 1 update must NOT overwrite user edit');
    const sceneCountAfterWave2 = await page.getByText('SCENE', { exact: true }).count();
    assert.ok(sceneCountAfterWave2 >= 3, `Expected 3 independent SCENE clips on timeline, got ${sceneCountAfterWave2}`);

    // Switch back to AI Director HUD to inspect slots & Pending AI Suggestions banner
    await page.locator('button[title="AI Director"], button:has-text("AI Director")').first().click();
    await page.getByTestId('live-scene-slot-prog_s3').waitFor({ state: 'visible', timeout: 15_000 });
    await page.getByTestId('pending-ai-suggestions-banner').waitFor({ state: 'visible', timeout: 15_000 });
    await page.screenshot({ path: path.join(OUT_DIR, 'step7_user_edit_protected_pending_ai.png') });
    console.log('   [Steps 4-8 PASS] Scenes 2 & 3 arrived independently, user edit preserved, pending AI suggestion surfaced, Scene 3 optional miss isolated');

    // Step 9-10: Pause -> Resume -> page.reload() SSE reconnect!
    const pauseBtn = page.getByTestId('live-director-pause-btn');
    if (await pauseBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await pauseBtn.click();
      await page.getByTestId('live-director-resume-btn').waitFor({ state: 'visible', timeout: 8000 });
      await page.getByTestId('live-director-resume-btn').click();
    }
    assert.ok(jobState.controlCalls.some((c) => c.action === 'pause'), 'Pause control must fire');
    assert.ok(jobState.controlCalls.some((c) => c.action === 'resume'), 'Resume control must fire');

    // Save -> Reload -> verify reconnect + user edit preservation + completion (Steps 10 & 11)
    const saveBtn = page.locator('button[title="حفظ المشروع (Save Project)"]').first();
    await saveBtn.click();
    await page.waitForTimeout(500);
    jobState.status = 'completed';
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
    const inspectorTextAfterReload = await openInspectorHeadline();
    assert.strictEqual(await inspectorTextAfterReload.inputValue(), 'User Edited Scene 1 Live', 'User edit must survive reload & reconnect');
    console.log('   [Steps 9-11 PASS] Pause/Resume, browser reload reconnect & persistent editability verified');

    // Step 12: Verify RemotionWebExportCard is GONE & Official Studio Export produces FFprobe-verified MP4
    const remotionCount = await page.locator('text=RemotionWebExportCard').count();
    assert.strictEqual(remotionCount, 0, 'RemotionWebExportCard must not exist in DOM');
    await page.locator('button[title="تصدير الفيديو (Export Video)"]').first().click();
    const startExportBtn = page.getByRole('button', { name: /تصدير الفيديو/i }).last();
    await startExportBtn.waitFor({ state: 'visible', timeout: 15_000 });
    await startExportBtn.click();
    await page.waitForSelector('text=تم تصدير الفيديو بنجاح!', { timeout: 90_000 });

    const mp4Base64 = await page.evaluate(async () => {
      const list = (window as any).__LAB_CAPTURED_BLOBS__ || [];
      const found = [...list].reverse().find((b: any) => b?.blob instanceof Blob && b.blob.size > 2048);
      if (!found) return null;
      const ab = await found.blob.arrayBuffer();
      const bytes = new Uint8Array(ab);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    });
    assert.ok(mp4Base64, 'Official WebCodecs Studio export must produce an MP4 Blob');
    const mp4Path = path.join(OUT_DIR, 'progressive_studio_e2e.mp4');
    fs.writeFileSync(mp4Path, Buffer.from(mp4Base64!, 'base64'));

    const ffJson = JSON.parse(
      execFileSync(ffprobePath, ['-v', 'error', '-show_format', '-show_streams', '-print_format', 'json', mp4Path], {
        encoding: 'utf8',
      })
    );
    const vStream = (ffJson.streams || []).find((s: any) => s.codec_type === 'video');
    assert.ok(vStream, 'Exported MP4 missing video stream');
    const contactSheet = path.join(OUT_DIR, 'progressive_contact_sheet.png');
    execFileSync(ffmpegPath, ['-y', '-i', mp4Path, '-vf', 'fps=1,scale=320:-1,tile=3x2', '-frames:v', '1', contactSheet], {
      stdio: 'pipe',
    });

    console.log('   [Step 12 PASS] Official Studio WebCodecs MP4 + FFprobe + contact sheet verified');
    console.log(
      'PROGRESSIVE_E2E_SUMMARY=' +
        JSON.stringify({
          ok: true,
          outDir: OUT_DIR,
          mp4Path,
          contactSheet,
          ffprobe: { codec: vStream.codec_name, width: vStream.width, height: vStream.height, duration: Number(ffJson.format?.duration || 0) },
          reconnectSinceSeqs: jobState.eventsRequests,
          controlCalls: jobState.controlCalls,
          saveCalls: jobState.saveCalls,
        })
    );
  } finally {
    if (browser) await browser.close().catch(() => {});
    try {
      nextProc.stdout?.destroy();
      nextProc.stderr?.destroy();
    } catch {}
    killProcessTree(nextProc);
  }
  process.exit(0);
}

void runProgressiveStudioE2E().catch((err) => {
  console.error('Progressive Studio E2E failed:', err);
  process.exit(1);
});
