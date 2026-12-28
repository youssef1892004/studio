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
const E2E_OUT_DIR =
  process.env.STUDIO_E2E_OUT_DIR || path.join(os.tmpdir(), 'muejam-studio-e2e');
const NEXT_PORT = Number(process.env.STUDIO_E2E_PORT || 3107);
const BASE_URL = `http://127.0.0.1:${NEXT_PORT}`;
const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

function createFixturePngBuffer(width = 640, height = 360): Buffer {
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
      const waveY = Math.round(height * (0.55 + 0.18 * Math.sin((x / width) * Math.PI * 3)));
      const onWave = Math.abs(y - waveY) <= 4;
      const inCard = x > 40 && x < width - 40 && y > 36 && y < height - 36;
      raw[p] = onWave ? 56 : inCard ? 20 : 12;
      raw[p + 1] = onWave ? 189 : inCard ? 36 : 18;
      raw[p + 2] = onWave ? 248 : inCard ? 66 : 36;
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

function createFixtureWavBuffer(durationSec = 2.0, freqHz = 330, sampleRate = 44100): Buffer {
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

function buildDeterministicE2EPlan(): CreativeProductionPlan {
  const base = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8')) as CreativeProductionPlan;
  const plan = structuredClone(base);
  plan.planId = 'cp_studio_e2e_1';
  plan.aspectRatio = '16:9';
  plan.resolution = { width: 1280, height: 720, fps: 30 };
  plan.language = 'en';
  plan.textDirection = 'ltr';
  plan.platform = 'youtube';
  plan.title = 'CloudPulse Latency E2E';
  plan.logline = 'Inspect live microservice latency spikes cleanly.';
  plan.brandIdentity = {
    brandName: 'CloudPulse',
    tagline: 'Every millisecond, visible.',
    primaryColor: '#0EA5E9',
    accentColor: '#10B981',
  };
  plan.scenes = plan.scenes.slice(0, 2).map((sc, idx) => {
    const next = structuredClone(sc);
    next.sceneNumber = idx + 1;
    next.sceneId = `e2e_s${idx + 1}`;
    next.durationSec = idx === 0 ? 3.4 : 2.0;
    const hl = idx === 0 ? 'Catch Latency Spikes' : 'Ship Clean Releases';
    const sub = idx === 0 ? 'Real-time trace inspection' : 'CloudPulse Studio E2E';
    next.visualExecutionMode = idx === 0 ? 'editorial_ui_showcase' : 'brand_lockup_reveal';
    next.layoutArchetype = idx === 0 ? 'product_showcase' : 'brand_lockup';
    if (next.artDirection) {
      next.artDirection.compositionRole = idx === 0 ? 'product_showcase' : 'brand_reveal';
    }
    next.typography = {
      hierarchy: 'hero_headline',
      entryAnimation: 'slide_in_up',
      placement: 'center',
      headline: hl,
      supportingCopy: sub,
      highlightWords: idx === 0 ? ['Latency'] : ['Clean'],
    };
    if (next.textAndTypography?.headline) {
      next.textAndTypography.headline.text = hl;
      next.textAndTypography.headline.emphasisWords = idx === 0 ? ['Latency'] : ['Clean'];
    }
    next.requiredAssets =
      idx === 0
        ? [
            {
              assetRequirementId: 'req_e2e_ui_1',
              assetKind: 'ui_screen',
              role: 'hero_subject',
              description: 'CloudPulse telemetry trace UI screenshot',
              visualStyleNotes: 'dark telemetry UI dashboard',
              searchKeywords: ['dashboard', 'telemetry'],
              priority: 'optional',
            },
          ]
        : [
            {
              assetRequirementId: 'req_e2e_prim_2',
              assetKind: 'motion_graphic_primitive',
              role: 'overlay',
              description: 'Subtle brand glow shimmer',
              visualStyleNotes: 'clean glow',
              searchKeywords: ['glow'],
              priority: 'optional',
            },
          ];
    return next;
  });

  if (plan.storyboard) plan.storyboard.sceneCount = plan.scenes.length;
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
  throw new Error(`Timed out waiting for Next.js server at ${url} after ${timeoutMs}ms`);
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

async function runStudioE2ELab(): Promise<void> {
  fs.mkdirSync(E2E_OUT_DIR, { recursive: true });
  const browserInfo = findLocalChromiumExecutable();
  if (!browserInfo) {
    throw new Error('No local Chromium executable found for studio-e2e-lab');
  }

  const nextBin = path.resolve(__dirname, '../../node_modules/next/dist/bin/next');
  console.log(`1. Starting real Next.js server on ${BASE_URL} (zero external network)...`);
  const nextProc = spawn(
    process.execPath,
    [nextBin, 'dev', '-p', String(NEXT_PORT), '-H', '127.0.0.1'],
    {
      cwd: path.resolve(__dirname, '../..'),
      env: {
        ...process.env,
        NODE_ENV: 'development',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let serverLogs = '';
  nextProc.stdout?.on('data', (d) => {
    serverLogs += d.toString();
    if (serverLogs.length > 8000) serverLogs = serverLogs.slice(-8000);
  });
  nextProc.stderr?.on('data', (d) => {
    serverLogs += d.toString();
    if (serverLogs.length > 8000) serverLogs = serverLogs.slice(-8000);
  });

  let browser: any = null;

  try {
    await waitForServerReady(`${BASE_URL}/en/studio/${PROJECT_ID}?tool=ai_director&mode=creative_brain`);
    console.log('   Next.js server ready.');

    const pngBuf = createFixturePngBuffer(640, 360);
    const voWav1 = createFixtureWavBuffer(1.5, 440);
    const voWav2 = createFixtureWavBuffer(1.5, 520);
    const musicWav = createFixtureWavBuffer(3.2, 220);

    const deterministicPlan = buildDeterministicE2EPlan();
    const compiledE2E = SceneCompiler.compileProductionPlan(deterministicPlan, {
      resolvedAssets: {
        'e2e_s1::req_e2e_ui_1': {
          assetRequirementId: 'req_e2e_ui_1',
          url: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fdashboard.png',
          proxyUrl: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fdashboard.png',
          mediaType: 'image',
          layerRole: 'replace_zone',
          name: 'CloudPulse ui_screenshot',
          title: 'Live Dashboard',
        },
      },
      resolvedVoiceovers: {
        e2e_s1: {
          url: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fvo1.wav',
          proxyUrl: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fvo1.wav',
          durationSec: 2.2,
          voiceId: 'mock-vo',
        },
        e2e_s2: {
          url: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fvo2.wav',
          proxyUrl: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fvo2.wav',
          durationSec: 1.5,
          voiceId: 'mock-vo',
        },
      },
      resolvedMusic: {
        url: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fbgm.wav',
        proxyUrl: '/api/asset-proxy?url=http%3A%2F%2F127.0.0.1%2Ffixtures%2Fbgm.wav',
        title: 'Ambient E2E Score',
        durationSec: 5.4,
        volume: 0.2,
        provider: 'synthesized_ambient_score',
      },
      requestedDurationSec: 5.4,
    });
    assert.ok(compiledE2E.validation.valid, `compiledE2E invalid: ${JSON.stringify(compiledE2E.validation)}`);

    // Stateful in-memory project store backing /api/graphql and /api/project/save-timeline
    const projectStore: {
      id: string;
      name: string;
      description: string;
      created_at: string;
      user_id: string;
      revision: number;
      blocks_json: any;
    } = {
      id: PROJECT_ID,
      name: 'Studio E2E Lab Project',
      description: 'Deterministic offline E2E validation',
      created_at: '2026-12-16T00:00:00.000Z',
      user_id: 'user_lab_e2e',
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

    const blockedExternalRequests: string[] = [];
    let saveTimelineCalls = 0;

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
          JSON.stringify({
            id: 'user_lab_e2e',
            email: 'lab@muejam.local',
            name: 'Lab Tester',
            role: 'user',
          })
        );
        localStorage.setItem('token', 'lab-e2e-jwt-token');
        localStorage.setItem('locale', 'en');
        localStorage.setItem('cookie_consent', 'true');
      } catch {}

      // Hook URL.createObjectURL so any exported MP4 Blob is directly captureable even without save-dialog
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
          body: JSON.stringify({
            active: true,
            plan: 'pro',
            status: 'active',
            credits_remaining: 5000,
            subscription: { status: 'active', plan_name: 'Pro', credits_remaining: 5000 },
          }),
        });
      }

      if (parsed.pathname === '/api/project/get-records') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
      }

      if (parsed.pathname.includes('graphql') || parsed.hostname.includes('graphql')) {
        const post = req.postDataJSON?.() || {};
        const queryStr = String(post.query || '');
        if (queryStr.includes('UpdateProjectBlocks')) {
          const rawBlocks = post.variables?.blocks_json;
          const nextBlocks = typeof rawBlocks === 'string' ? JSON.parse(rawBlocks) : rawBlocks;
          projectStore.blocks_json = { ...projectStore.blocks_json, ...nextBlocks };
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              data: {
                update_Voice_Studio_projects_by_pk: {
                  id: projectStore.id,
                  created_at: projectStore.created_at,
                },
              },
            }),
          });
        }
        if (queryStr.includes('UpdateProject')) {
          if (post.variables?.name) projectStore.name = post.variables.name;
          if (post.variables?.description) projectStore.description = post.variables.description;
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              data: {
                update_Voice_Studio_projects_by_pk: {
                  id: projectStore.id,
                  name: projectStore.name,
                  description: projectStore.description,
                },
              },
            }),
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
        saveTimelineCalls += 1;
        const body = req.postDataJSON?.() || {};
        const incomingBlocks = body.blocksJson || {};
        const nextRev = projectStore.revision + 1;
        projectStore.revision = nextRev;
        const mergedMeta =
          body.aiMetadataDelta && typeof body.aiMetadataDelta === 'object'
            ? { ...(projectStore.blocks_json?.aiMetadata || {}), ...body.aiMetadataDelta }
            : incomingBlocks.aiMetadata ?? projectStore.blocks_json?.aiMetadata;
        projectStore.blocks_json = {
          ...(projectStore.blocks_json || {}),
          ...incomingBlocks,
          aiMetadata: mergedMeta,
          timelineRevision: nextRev,
        };
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            message: 'Timeline saved successfully',
            projectId: projectStore.id,
            revision: nextRev,
          }),
        });
      }

      if (parsed.pathname === '/api/creation-chat/jobs' && req.method() === 'POST') {
        const body = req.postDataJSON?.() || {};
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            job: {
              id: 'job_e2e_live_1',
              projectId: PROJECT_ID,
              userId: '22222222-2222-4222-8222-222222222222',
              jobType: 'video_production',
              status: 'running',
              executionMode: 'server_worker',
              progressPercent: 10,
              steps: [],
              inputPayload: {
                ...body,
                pipelineMode: 'progressive_live',
                generationSessionId: 'sess_e2e_1',
              },
              checkpoint: { generationSessionId: 'sess_e2e_1', sessionState: 'active' },
              retryCount: 0,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          }),
        });
      }

      if (parsed.pathname === '/api/creation-chat/jobs' && req.method() === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ jobs: [] }),
        });
      }

      if (parsed.pathname === '/api/creation-chat/jobs/job_e2e_live_1/events') {
        const sseFrame = (id: number | null, eventName: string, payload: unknown) =>
          `${id !== null ? `id: ${id}\n` : ''}event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
        const ts = '2026-01-01T00:00:01.000Z';
        const jobStub = {
          id: 'job_e2e_live_1',
          projectId: PROJECT_ID,
          userId: '22222222-2222-4222-8222-222222222222',
          jobType: 'video_production',
          status: 'completed',
          executionMode: 'server_worker',
          progressPercent: 100,
          steps: [],
          inputPayload: { pipelineMode: 'progressive_live', generationSessionId: 'sess_e2e_1' },
          retryCount: 0,
          createdAt: ts,
          updatedAt: ts,
        };
        const streamBody = [
          sseFrame(null, 'snapshot', {
            job: { ...jobStub, status: 'running', progressPercent: 10 },
            generationSessionId: 'sess_e2e_1',
            historyTruncated: false,
            authoritativeSnapshotRequired: false,
            oldestRetainedSeq: 0,
            latestSeq: 0,
            plan: null,
            compiledScenes: [],
            sceneStatuses: {},
            telemetry: null,
          }),
          sseFrame(1, 'storyboard_ready', {
            seq: 1,
            generationSessionId: 'sess_e2e_1',
            jobId: 'job_e2e_live_1',
            projectId: PROJECT_ID,
            ts,
            type: 'storyboard_ready',
            payload: {
              planId: deterministicPlan.planId,
              title: deterministicPlan.title,
              logline: deterministicPlan.logline,
              aspectRatio: deterministicPlan.aspectRatio,
              totalDurationSec: deterministicPlan.totalDurationSec,
              timedBeats: deterministicPlan.scenes.map((s) => ({
                sceneId: s.sceneId,
                sceneNumber: s.sceneNumber,
                title: s.title,
                startTimeSec: s.startTimeSec,
                durationSec: s.durationSec,
              })),
            },
          }),
          sseFrame(2, 'scene_materialized', {
            seq: 2,
            generationSessionId: 'sess_e2e_1',
            jobId: 'job_e2e_live_1',
            projectId: PROJECT_ID,
            sceneId: deterministicPlan.scenes[0].sceneId,
            ts,
            type: 'scene_materialized',
            payload: {
              scene: deterministicPlan.scenes[0],
              compiledScene: compiledE2E.scenes[0],
              sceneIndex: 0,
              totalScenes: 2,
            },
          }),
          sseFrame(3, 'scene_materialized', {
            seq: 3,
            generationSessionId: 'sess_e2e_1',
            jobId: 'job_e2e_live_1',
            projectId: PROJECT_ID,
            sceneId: deterministicPlan.scenes[1].sceneId,
            ts,
            type: 'scene_materialized',
            payload: {
              scene: deterministicPlan.scenes[1],
              compiledScene: compiledE2E.scenes[1],
              sceneIndex: 1,
              totalScenes: 2,
            },
          }),
          sseFrame(4, 'scene_ready', {
            seq: 4,
            generationSessionId: 'sess_e2e_1',
            jobId: 'job_e2e_live_1',
            projectId: PROJECT_ID,
            sceneId: deterministicPlan.scenes[0].sceneId,
            ts,
            type: 'scene_ready',
            payload: {
              scene: deterministicPlan.scenes[0],
              compiledScene: compiledE2E.scenes[0],
              status: 'ready',
            },
          }),
          sseFrame(5, 'scene_ready', {
            seq: 5,
            generationSessionId: 'sess_e2e_1',
            jobId: 'job_e2e_live_1',
            projectId: PROJECT_ID,
            sceneId: deterministicPlan.scenes[1].sceneId,
            ts,
            type: 'scene_ready',
            payload: {
              scene: deterministicPlan.scenes[1],
              compiledScene: compiledE2E.scenes[1],
              status: 'ready',
            },
          }),
          sseFrame(6, 'generation_completed', {
            seq: 6,
            generationSessionId: 'sess_e2e_1',
            jobId: 'job_e2e_live_1',
            projectId: PROJECT_ID,
            ts,
            type: 'generation_completed',
            payload: {
              plan: deterministicPlan,
              masterMusic: (() => {
                const m = (compiledE2E.masterTimelineItems || []).find((i: any) => i.type === 'music');
                return m
                  ? {
                      url: m.audioUrl || m.url,
                      name: m.name || 'Ambient E2E Score',
                      content: m.content || 'Background Music',
                      durationSec: m.sourceDuration || m.duration || 5.4,
                      volume: m.volume ?? 0.25,
                    }
                  : undefined;
              })(),
              telemetry: { ttfsMs: 45, ttfpMs: 90, totalElapsedMs: 120 },
            },
          }),
          sseFrame(null, 'done', { status: 'completed', jobId: 'job_e2e_live_1' }),
        ].join('');

        return route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
          },
          body: streamBody,
        });
      }

      if (parsed.pathname === '/api/ai/creative-brain/plan') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            plan: deterministicPlan,
          }),
        });
      }

      if (parsed.pathname === '/api/ai/creative-brain/resolve-assets') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            compiledProject: compiledE2E,
            resolutionReport: {
              planId: deterministicPlan.planId,
              processedSceneNumbers: [1, 2],
              visualDecisions: [],
              sfxResolutions: [],
              voiceoverResolutions: [],
              summary: {
                realVisualsBound: 1,
                generatedImagesBound: 0,
                svgOverlaysPreserved: 1,
                sfxBound: 0,
                backgroundMusicBound: true,
                voiceoversGenerated: 2,
              },
            },
          }),
        });
      }

      if (parsed.pathname === '/api/asset-proxy') {
        const inner = parsed.searchParams.get('url') || '';
        if (inner.includes('vo2.wav')) {
          return route.fulfill({
            status: 200,
            headers: { 'Content-Type': 'audio/wav', 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' },
            body: voWav2,
          });
        }
        if (inner.includes('bgm.wav')) {
          return route.fulfill({
            status: 200,
            headers: { 'Content-Type': 'audio/wav', 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' },
            body: musicWav,
          });
        }
        if (inner.includes('.wav')) {
          return route.fulfill({
            status: 200,
            headers: { 'Content-Type': 'audio/wav', 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' },
            body: voWav1,
          });
        }
        return route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' },
          body: pngBuf,
        });
      }

      // Allow local Next.js app bundles/routes & data:/blob: ONLY; abort any external URL
      const isLocal =
        reqUrl.startsWith(`${BASE_URL}/`) ||
        reqUrl.startsWith('http://127.0.0.1:') ||
        reqUrl.startsWith('data:') ||
        reqUrl.startsWith('blob:');
      if (!isLocal) {
        blockedExternalRequests.push(reqUrl);
        return route.abort();
      }
      return route.continue();
    });

    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on('console', (msg: any) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err: any) => {
      consoleErrors.push(String(err));
    });

    // A-C: Navigate to real Studio AI Creative Brain view
    console.log('2. Opening real Studio page (/en/studio/...?tool=ai_director&mode=creative_brain)...');
    await page.goto(`${BASE_URL}/en/studio/${PROJECT_ID}?tool=ai_director&mode=creative_brain`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });

    // Wait for loading overlay to clear and Creative Brain UI to appear
    // (In case left sidebar defaulted to Director Classic, switch mode tab if visible)
    const creativeBrainTab = page.getByRole('button', { name: /Creative Brain|العقل الإبداعي/i }).first();
    const briefInput = page
      .locator('textarea[placeholder*="Describe your concept" i], textarea[placeholder*="صف المشروع" i]')
      .first();

    try {
      await briefInput.waitFor({ state: 'visible', timeout: 25_000 });
    } catch {
      if (await creativeBrainTab.isVisible().catch(() => false)) {
        await creativeBrainTab.click();
      }
      await briefInput.waitFor({ state: 'visible', timeout: 20_000 });
    }
    await briefInput.fill('CloudPulse SaaS product demo monitoring microservice latency');

    const generateBtn = page.getByTestId('creative-brain-generate-btn');
    await generateBtn.waitFor({ state: 'visible', timeout: 15_000 });
    await generateBtn.click();

    // Wait for Canvas pre-apply preview player (Batch 5 migration!)
    const canvasPlayer = page.getByTestId('canvas-plan-preview-player');
    await canvasPlayer.waitFor({ state: 'visible', timeout: 25_000 });
    const rendererAttr = await canvasPlayer.getAttribute('data-renderer');
    assert.strictEqual(rendererAttr, 'canvas', `Expected CanvasPlanPreviewPlayer data-renderer="canvas", got "${rendererAttr}"`);

    // Wait for progressive timeline materialization completion
    await page.getByTestId('live-scene-slot-e2e_s2').waitFor({ state: 'visible', timeout: 15_000 });
    await page.waitForTimeout(400);

    // Verify pre-apply Canvas actually drew non-black pixels
    const previewHasPixels = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="canvas-plan-preview-player"]');
      const canvas = root?.querySelector('canvas') as HTMLCanvasElement | null;
      if (!canvas) return { ok: false, reason: 'no canvas element inside canvas-plan-preview-player' };
      const ctx = canvas.getContext('2d');
      if (!ctx) return { ok: false, reason: 'no 2d context' };
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let lit = 0;
      for (let i = 0; i < data.length; i += 16) {
        if (data[i] + data[i + 1] + data[i + 2] > 20) lit += 1;
      }
      return { ok: lit > 200, lit, w: canvas.width, h: canvas.height };
    });
    assert.ok(previewHasPixels.ok, `Pre-apply Canvas preview appeared blank: ${JSON.stringify(previewHasPixels)}`);
    const previewShot = path.join(E2E_OUT_DIR, 'studio_e2e_preview.png');
    await page.screenshot({ path: previewShot });
    console.log(`   [A-C PASS] CanvasPlanPreviewPlayer rendered non-black frames (${previewHasPixels.w}x${previewHasPixels.h}, lit=${previewHasPixels.lit})`);

    // Dismiss cookie banner if present so bottom/timeline area is unobstructed
    const cookieOkBtn = page.getByRole('button', { name: /موافقة|Accept/i }).first();
    if (await cookieOkBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
      await cookieOkBtn.click();
    }

    // D-G: Live Progressive Director already materialized scenes onto Native Timeline; verify SCENE badge & optional manual re-apply card
    const applyCard = page.getByTestId('creative-brain-timeline-apply-card').first();
    await applyCard.scrollIntoViewIfNeeded().catch(() => {});

    const openInspectorText = async () => {
      const sceneBadge = page.getByText('SCENE', { exact: true }).first();
      try {
        await sceneBadge.waitFor({ state: 'visible', timeout: 15_000 });
      } catch (waitErr) {
        console.error('CONSOLE_ERRORS_BEFORE_FAILURE:', consoleErrors);
        await page.screenshot({ path: path.join(E2E_OUT_DIR, 'studio_e2e_debug_missing_scene.png') }).catch(() => {});
        throw waitErr;
      }
      await sceneBadge.click();

      const propsBtn = page.locator('button[title="Properties"]').first();
      const inspectorText = page.locator('textarea[placeholder="أدخل النص هنا..."]').first();
      const elementChipsLocator = page
        .locator('button:has(span.truncate):has(svg.lucide-type), button:has(span.truncate):has-text("Headline"), button:has(span.truncate):has-text("Subtext")')
        .first();
      const propsPanelMarker = page.locator('text=محتوى النص (Text Content)').first();

      const inspectorAlreadyOpen =
        (await elementChipsLocator.isVisible({ timeout: 500 }).catch(() => false)) ||
        (await propsPanelMarker.isVisible({ timeout: 500 }).catch(() => false)) ||
        (await page.locator('text=إعادة التعيين').first().isVisible({ timeout: 500 }).catch(() => false));
      if (!inspectorAlreadyOpen) {
        await propsBtn.click();
      }

      if (!(await inspectorText.isVisible({ timeout: 1200 }).catch(() => false))) {
        try {
          await elementChipsLocator.waitFor({ state: 'visible', timeout: 15_000 });
          await elementChipsLocator.click();
        } catch (err) {
          await page.screenshot({ path: path.join(E2E_OUT_DIR, 'studio_e2e_debug_inspector.png') }).catch(() => {});
          throw err;
        }
      }
      await inspectorText.waitFor({ state: 'visible', timeout: 15_000 });
      return inspectorText;
    };

    const inspectorText = await openInspectorText();
    const originalHeadline = await inspectorText.inputValue();
    const editedHeadline = 'Edited Latency Guard E2E';
    await inspectorText.fill(editedHeadline);
    await inspectorText.blur();
    await page.waitForTimeout(250);
    assert.strictEqual(await inspectorText.inputValue(), editedHeadline, 'Headline edit did not commit in inspector');

    // Undo -> verify reverted, Redo -> verify restored
    const undoBtn = page.locator('button[title="Undo"]').first();
    await undoBtn.click();
    await page.waitForTimeout(300);
    const afterUndoVal = await inspectorText.inputValue();
    assert.strictEqual(afterUndoVal, originalHeadline, `Undo expected "${originalHeadline}", got "${afterUndoVal}"`);

    const redoBtn = page.locator('button[title="Redo"]').first();
    await redoBtn.click();
    await page.waitForTimeout(300);
    const afterRedoVal = await inspectorText.inputValue();
    assert.strictEqual(afterRedoVal, editedHeadline, `Redo expected "${editedHeadline}", got "${afterRedoVal}"`);

    // Explicit manual save & wait for POST /api/project/save-timeline persistence
    const saveBtn = page.locator('button[title="حفظ المشروع (Save Project)"]').first();
    const beforeSaves = saveTimelineCalls;
    await saveBtn.click();
    const waitStart = Date.now();
    while (saveTimelineCalls === beforeSaves && Date.now() - waitStart < 10_000) {
      await page.waitForTimeout(150);
    }
    assert.ok(saveTimelineCalls > beforeSaves, 'Clicking Save Project did not call /api/project/save-timeline');

    // Reload page and confirm edited headline survived reload & remains editable
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
    const reloadedInspectorText = await openInspectorText();
    const reloadedVal = await reloadedInspectorText.inputValue();
    assert.strictEqual(
      reloadedVal,
      editedHeadline,
      `Edited text "${editedHeadline}" did not survive page reload (got "${reloadedVal}")`
    );
    const reloadedShot = path.join(E2E_OUT_DIR, 'studio_e2e_reloaded.png');
    await page.screenshot({ path: reloadedShot });
    console.log(`   [D-G PASS] Native Timeline apply, edit, Undo/Redo, Save (calls=${saveTimelineCalls}), and Reload persistence verified`);

    // H-I: Open Export Modal -> Start Real Studio WebCodecs Export -> Capture MP4 -> FFprobe/FFmpeg
    const openExportBtn = page.locator('button[title="تصدير الفيديو (Export Video)"]').first();
    await openExportBtn.click();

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
    assert.ok(mp4Base64, 'Studio Export completed but no WebCodecs MP4 Blob was captured');

    const mp4Path = path.join(E2E_OUT_DIR, 'studio_e2e_export.mp4');
    fs.writeFileSync(mp4Path, Buffer.from(mp4Base64!, 'base64'));

    const ffprobeRaw = execFileSync(
      ffprobePath,
      ['-v', 'error', '-show_format', '-show_streams', '-print_format', 'json', mp4Path],
      { encoding: 'utf8' }
    );
    const ffJson = JSON.parse(ffprobeRaw);
    const vStream = (ffJson.streams || []).find((s: any) => s.codec_type === 'video');
    const aStream = (ffJson.streams || []).find((s: any) => s.codec_type === 'audio');
    const durationSec = Number(ffJson.format?.duration || 0);
    assert.ok(vStream, 'Studio E2E MP4 missing video stream');
    assert.ok(aStream, 'Studio E2E MP4 missing audio stream');
    assert.ok(durationSec >= 2.0, `Studio E2E MP4 duration too short: ${durationSec}s`);

    const volRes = spawnSync(ffmpegPath, ['-i', mp4Path, '-af', 'volumedetect', '-f', 'null', '-'], {
      encoding: 'utf8',
    });
    const volOut = `${volRes.stdout || ''}\n${volRes.stderr || ''}`;
    const volMatch = volOut.match(/mean_volume:\s*([-\d.]+)\s*dB/);
    assert.ok(volMatch, `ffmpeg volumedetect failed on Studio E2E MP4: ${volOut.slice(0, 300)}`);

    const frameStart = path.join(E2E_OUT_DIR, 'e2e_frame_start.png');
    const frameMid = path.join(E2E_OUT_DIR, 'e2e_frame_mid.png');
    const frameEnd = path.join(E2E_OUT_DIR, 'e2e_frame_end.png');
    execFileSync(ffmpegPath, ['-y', '-ss', '0.050', '-i', mp4Path, '-frames:v', '1', frameStart], { stdio: 'pipe' });
    execFileSync(
      ffmpegPath,
      ['-y', '-ss', Math.max(0.2, durationSec * 0.5).toFixed(3), '-i', mp4Path, '-frames:v', '1', frameMid],
      { stdio: 'pipe' }
    );
    execFileSync(
      ffmpegPath,
      ['-y', '-ss', Math.max(0.2, durationSec - 0.15).toFixed(3), '-i', mp4Path, '-frames:v', '1', frameEnd],
      { stdio: 'pipe' }
    );

    const summary = {
      ok: true,
      outDir: E2E_OUT_DIR,
      mp4Path,
      ffprobe: {
        videoCodec: vStream.codec_name,
        width: vStream.width,
        height: vStream.height,
        audioCodec: aStream.codec_name,
        durationSec,
      },
      meanVolume: volMatch[0],
      saveTimelineCalls,
      reloadedHeadline: reloadedVal,
      blockedExternalRequests,
      screenshots: { previewShot, reloadedShot, frameStart, frameMid, frameEnd },
      consoleErrorCount: consoleErrors.length,
    };
    fs.writeFileSync(path.join(E2E_OUT_DIR, 'studio_e2e_report.json'), JSON.stringify(summary, null, 2));
    console.log(
      `   [H-I PASS] Studio WebCodecs MP4 exported & verified (stream=${vStream.width}x${vStream.height} ${vStream.codec_name}, audio=${aStream.codec_name}, dur=${durationSec.toFixed(2)}s, ${volMatch[0]}, externalBlocked=${blockedExternalRequests.length})`
    );
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    try {
      nextProc.stdout?.destroy();
      nextProc.stderr?.destroy();
    } catch {}
    killProcessTree(nextProc);
  }
  process.exit(0);
}

runStudioE2ELab().catch((err) => {
  console.error('Studio E2E Lab failed honestly:', err);
  process.exit(1);
});
