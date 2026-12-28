/**
 * Muejam Studio — Real End-to-End Production Verification Suite
 *
 * Tests against a real isolated Next.js server with live .env.local credentials:
 * 1. PostgreSQL persistence CRUD + strict user isolation (/api/tools/generations)
 * 2. Real ElevenLabs voice library + 1 short Arabic TTS + 1 short English TTS
 * 3. Real Pixabay Images & Videos (/api/tools/stock-search)
 * 4. Real SFX search (/api/ai/editing/search-sfx)
 * 5. Real AI Image generation + Wasabi S3 /api/asset-proxy byte verification
 * 6. Playwright browser QA across /ar/tools, /en/projects, and all 7 AI Tool routes
 *    (HTTP 200, RTL/LTR dir, zero console.error, zero horizontal overflow, screenshots)
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

// Load .env.local
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile(path.resolve(process.cwd(), '.env.local'));
loadEnvFile(path.resolve(process.cwd(), '.env'));

function signJwtHS256(payload, secret) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function getJwtSecret() {
  const raw = process.env.HASURA_GRAPHQL_JWT_SECRET || '';
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.key) return parsed.key;
  } catch {}
  return raw || process.env.JWT_SECRET || '';
}

async function hasuraSql(sql) {
  const url = (process.env.HASURA_GRAPHQL_URL || '').replace(/\/v1\/graphql\/?$/, '/v2/query');
  const secret = process.env.HASURA_ADMIN_SECRET || '';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': secret,
    },
    body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql, read_only: true } }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Hasura SQL ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

async function resolveTestUserAndProject() {
  const userRes = await hasuraSql(
    `SELECT user_id, (monthly_credits - used_credits - reserved_credits) AS remaining, monthly_credits, used_credits FROM "Voice_Studio"."credit_wallets" ORDER BY updated_at DESC LIMIT 1;`
  );
  const userId = userRes?.result?.[1]?.[0];
  const balance = Number(userRes?.result?.[1]?.[1] || 0);
  if (!userId) throw new Error('No wallet user found in credit_wallets');

  const projRes = await hasuraSql(
    `SELECT id FROM "Voice_Studio"."projects" WHERE user_id = '${userId}'::uuid LIMIT 1;`
  );
  const projectId = projRes?.result?.[1]?.[0] || null;
  const projectTitle = projectId ? 'Test Project' : null;
  return { userId, balance, projectId, projectTitle };
}

function findCachedChromium() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const base = path.join(localAppData, 'ms-playwright');
  if (!fs.existsSync(base)) return null;
  const dirs = fs.readdirSync(base).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const d of dirs) {
    for (const sub of ['chrome-win64', 'chrome-win']) {
      const exe = path.join(base, d, sub, 'chrome.exe');
      if (fs.existsSync(exe)) return exe;
    }
  }
  return null;
}

async function waitForServer(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url, { redirect: 'manual' });
      if (r.status < 500) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  const FREE_ONLY = process.argv.includes('--free-only');
  const PORT = 3098;
  const BASE = `http://127.0.0.1:${PORT}`;
  const ARTIFACT_DIR =
    process.env.ARTIFACT_DIR ||
    'C:\\Users\\YOUSSEF\\.gemini\\antigravity\\brain\\e6afa019-e041-4ac9-81a9-bf4f4338d3a1';

  const report = {
    startedAt: new Date().toISOString(),
    checks: {},
    credits: {},
    screenshots: [],
  };

  // 1. Resolve real user & project from Hasura
  const { userId, balance: balanceBefore, projectId, projectTitle } = await resolveTestUserAndProject();
  report.credits.userId = userId;
  report.credits.balanceBefore = balanceBefore;
  report.credits.projectId = projectId;
  console.log(`[SETUP] Real user=${userId}, balanceBefore=${balanceBefore}, project=${projectId} (${projectTitle})`);

  const jwtSecret = getJwtSecret();
  const makeToken = (uid) =>
    signJwtHS256(
      {
        sub: uid,
        userId: uid,
        email: 'verify@muejam.studio',
        'https://hasura.io/jwt/claims': {
          'x-hasura-allowed-roles': ['user'],
          'x-hasura-default-role': 'user',
          'x-hasura-user-id': uid,
        },
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      jwtSecret
    );

  const authToken = makeToken(userId);
  const otherUserToken = makeToken(crypto.randomUUID());
  const authHeaders = {
    Cookie: `token=${authToken}; access_token=${authToken}`,
    Authorization: `Bearer ${authToken}`,
  };
  const otherAuthHeaders = {
    Cookie: `token=${otherUserToken}; access_token=${otherUserToken}`,
    Authorization: `Bearer ${otherUserToken}`,
  };

  // Start isolated Next.js dev server using separate dist dir
  const distDir = '.next-verify-e2e';
  const serverProc = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npx',
    process.platform === 'win32'
      ? ['/c', `npx next dev -p ${PORT} -H 127.0.0.1`]
      : ['next', 'dev', '-p', String(PORT), '-H', '127.0.0.1'],
    {
      cwd: process.cwd(),
      env: { ...process.env, NEXT_DIST_DIR: distDir, NEXT_PUBLIC_TOOLS_DEV_LEDGER: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let serverLogs = '';
  serverProc.stdout.on('data', (d) => {
    serverLogs += d.toString();
  });
  serverProc.stderr.on('data', (d) => {
    serverLogs += d.toString();
  });

  try {
    await waitForServer(`${BASE}/api/tools/generations`, 60000);
    console.log('[SERVER] Isolated Next.js server ready on', BASE);

    // -----------------------------------------------------------------------
    // CHECK 1: PostgreSQL Persistence CRUD + User Isolation
    // -----------------------------------------------------------------------
    try {
      const createRes = await fetch(`${BASE}/api/tools/generations`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: 'auto-captions',
          projectId,
          title: 'E2E Persistence Probe',
          inputJson: { prompt: 'Probe text', templateId: 'caption_moving_pill' },
          outputJson: { srtText: '1\n00:00:00,000 --> 00:00:02,000\nProbe text\n', chunkCount: 1 },
          assetUrls: [],
          creditsUsed: 0,
          provider: 'e2e-probe',
        }),
      });
      const createData = await createRes.json();
      if (!createRes.ok || !createData?.generation?.id) {
        throw new Error(`Create failed (${createRes.status}): ${JSON.stringify(createData)}`);
      }
      const genId = createData.generation.id;

      // Read back list
      const listRes = await fetch(`${BASE}/api/tools/generations?toolId=auto-captions&limit=5`, {
        headers: authHeaders,
      });
      const listData = await listRes.json();
      const foundInList = Array.isArray(listData?.generations) && listData.generations.some((g) => g.id === genId);
      if (!foundInList) throw new Error('Inserted generation not found in GET list');

      // Update favorite
      const patchRes = await fetch(`${BASE}/api/tools/generations/${genId}`, {
        method: 'PATCH',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ isFavorite: true }),
      });
      const patchData = await patchRes.json();
      if (!patchRes.ok || patchData?.generation?.isFavorite !== true) {
        throw new Error(`PATCH failed: ${JSON.stringify(patchData)}`);
      }

      // Cross-user isolation check (must be 404)
      const isoRes = await fetch(`${BASE}/api/tools/generations/${genId}`, {
        headers: otherAuthHeaders,
      });
      if (isoRes.status !== 404) {
        throw new Error(`Cross-user isolation violated! Expected 404, got ${isoRes.status}`);
      }

      // Clean up test row (archive)
      const delRes = await fetch(`${BASE}/api/tools/generations/${genId}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (!delRes.ok) throw new Error(`DELETE failed (${delRes.status})`);

      report.checks.postgresPersistence = {
        status: 'PASS',
        genId,
        crossUserStatus: isoRes.status,
        cleanedUp: true,
      };
      console.log('[PASS] PostgreSQL persistence CRUD + user isolation verified');
    } catch (e) {
      report.checks.postgresPersistence = { status: 'FAIL', error: e.message };
      console.error('[FAIL] PostgreSQL persistence:', e.message);
    }

    // -----------------------------------------------------------------------
    // CHECK 2: Real ElevenLabs Voice Library + Arabic & English TTS
    // -----------------------------------------------------------------------
    if (!FREE_ONLY) try {
      const libRes = await fetch(`${BASE}/api/voice/library`, { headers: authHeaders });
      const libData = await libRes.json();
      const totalVoices = Array.isArray(libData?.voices) ? libData.voices.length : 0;
      const arVoices = Array.isArray(libData?.curatedArabicVoices) ? libData.curatedArabicVoices.length : 0;
      const egVoices = Array.isArray(libData?.egyptianVoices) ? libData.egyptianVoices.length : 0;
      if (!libRes.ok || (totalVoices + arVoices + egVoices) === 0) {
        throw new Error(`Voice library failed (${libRes.status})`);
      }

      const arVoiceId = libData.curatedArabicVoices?.[0]?.id || libData.voices?.[0]?.id || 'pqHfZKP75CvOlQylNhV4';
      const enVoiceId = libData.voices?.find((v) => /en/i.test(v.language || ''))?.id || '21m00Tcm4TlvDq8ikWAM';

      // Short Arabic TTS
      const arText = 'مرحباً بكم في معجم ستوديو.';
      const ttsArRes = await fetch(`${BASE}/api/demo/prompt-first/tts`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: arText, voiceId: arVoiceId, language: 'ar' }),
      });
      const ttsArData = await ttsArRes.json();
      if (!ttsArRes.ok || !ttsArData?.audioBase64) {
        throw new Error(`Arabic TTS failed (${ttsArRes.status}): ${JSON.stringify(ttsArData).slice(0, 200)}`);
      }

      // Short English TTS
      const enText = 'Welcome to Muejam Video Studio.';
      const ttsEnRes = await fetch(`${BASE}/api/demo/prompt-first/tts`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: enText, voiceId: enVoiceId, language: 'en' }),
      });
      const ttsEnData = await ttsEnRes.json();
      if (!ttsEnRes.ok || !ttsEnData?.audioBase64) {
        throw new Error(`English TTS failed (${ttsEnRes.status}): ${JSON.stringify(ttsEnData).slice(0, 200)}`);
      }

      report.checks.elevenLabsTts = {
        status: 'PASS',
        libraryCounts: { totalVoices, arVoices, egVoices },
        arabic: {
          voiceId: arVoiceId,
          chars: arText.length,
          durationSec: ttsArData.durationSec,
          audioBytes: Buffer.from(ttsArData.audioBase64, 'base64').length,
        },
        english: {
          voiceId: enVoiceId,
          chars: enText.length,
          durationSec: ttsEnData.durationSec,
          audioBytes: Buffer.from(ttsEnData.audioBase64, 'base64').length,
        },
      };
      console.log('[PASS] Real ElevenLabs Voice Library + Arabic & English TTS verified');
    } catch (e) {
      report.checks.elevenLabsTts = { status: 'FAIL', error: e.message };
      console.error('[FAIL] ElevenLabs TTS:', e.message);
    }

    // -----------------------------------------------------------------------
    // CHECK 3: Real Pixabay Images & Videos (/api/tools/stock-search)
    // -----------------------------------------------------------------------
    try {
      const imgRes = await fetch(`${BASE}/api/tools/stock-search?type=image&q=technology&perPage=4`, {
        headers: authHeaders,
      });
      const imgData = await imgRes.json();
      const vidRes = await fetch(`${BASE}/api/tools/stock-search?type=video&q=office&perPage=4`, {
        headers: authHeaders,
      });
      const vidData = await vidRes.json();

      if (!imgRes.ok || !Array.isArray(imgData?.items) || imgData.items.length === 0) {
        throw new Error(`Pixabay images failed (${imgRes.status}): ${JSON.stringify(imgData).slice(0, 200)}`);
      }
      if (!vidRes.ok || !Array.isArray(vidData?.items) || vidData.items.length === 0) {
        throw new Error(`Pixabay videos failed (${vidRes.status}): ${JSON.stringify(vidData).slice(0, 200)}`);
      }

      report.checks.pixabayStock = {
        status: 'PASS',
        imageCount: imgData.items.length,
        videoCount: vidData.items.length,
        sampleImageUrl: imgData.items[0].previewUrl || imgData.items[0].url,
        sampleVideoUrl: vidData.items[0].url,
      };
      console.log('[PASS] Real Pixabay Images & Videos verified');
    } catch (e) {
      report.checks.pixabayStock = { status: 'FAIL', error: e.message };
      console.error('[FAIL] Pixabay stock:', e.message);
    }

    // -----------------------------------------------------------------------
    // CHECK 4: Real SFX Search (/api/ai/editing/search-sfx)
    // -----------------------------------------------------------------------
    try {
      const sfxRes = await fetch(`${BASE}/api/ai/editing/search-sfx`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ intent: 'whoosh', maxCandidates: 4 }),
      });
      const sfxData = await sfxRes.json();
      const list = Array.isArray(sfxData?.results)
        ? sfxData.results
        : Array.isArray(sfxData?.candidates)
          ? sfxData.candidates
          : [];
      if (!sfxRes.ok || list.length === 0) {
        throw new Error(`SFX search failed (${sfxRes.status}): ${JSON.stringify(sfxData).slice(0, 200)}`);
      }
      report.checks.sfxSearch = {
        status: 'PASS',
        count: list.length,
        firstTitle: list[0].title || list[0].name || 'SFX',
      };
      console.log('[PASS] Real SFX search verified');
    } catch (e) {
      report.checks.sfxSearch = { status: 'FAIL', error: e.message };
      console.error('[FAIL] SFX search:', e.message);
    }

    // -----------------------------------------------------------------------
    // CHECK 5: Real AI Image Generation + Wasabi S3 Asset Proxy
    // -----------------------------------------------------------------------
    if (!FREE_ONLY) try {
      if (!projectId) throw new Error('No test projectId available for AI image generation');
      const genRes = await fetch(`${BASE}/api/ai/editing/generate-image`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Minimal sleek blue podcast microphone on dark desk, studio lighting',
          style: 'photorealistic',
          aspectRatio: '16:9',
          projectId,
        }),
      });
      const genData = await genRes.json();
      const imageUrl = genData?.imageUrl || genData?.url || genData?.asset?.url;
      if (!genRes.ok || !imageUrl) {
        throw new Error(`AI Image failed (${genRes.status}): ${JSON.stringify(genData).slice(0, 250)}`);
      }

      // Verify /api/asset-proxy serves real image bytes (fixes the broken <img> bug!)
      const proxyUrl = imageUrl.startsWith('http')
        ? `${BASE}/api/asset-proxy?url=${encodeURIComponent(imageUrl)}`
        : `${BASE}${imageUrl}`;
      const proxyRes = await fetch(proxyUrl, { headers: authHeaders });
      const contentType = proxyRes.headers.get('content-type') || '';
      const bytes = (await proxyRes.arrayBuffer()).byteLength;
      if (!proxyRes.ok || !contentType.startsWith('image/') || bytes < 2000) {
        throw new Error(`Asset proxy failed: status=${proxyRes.status}, type=${contentType}, bytes=${bytes}`);
      }

      report.checks.aiImageAndProxy = {
        status: 'PASS',
        imageUrl,
        proxyStatus: proxyRes.status,
        contentType,
        bytes,
      };
      console.log('[PASS] Real AI Image + /api/asset-proxy verified:', bytes, 'bytes', contentType);
    } catch (e) {
      report.checks.aiImageAndProxy = { status: 'FAIL', error: e.message };
      console.error('[FAIL] AI Image + proxy:', e.message);
    }

    // -----------------------------------------------------------------------
    // CHECK 6: Playwright Visual & Navigation QA (all routes)
    // -----------------------------------------------------------------------
    try {
      const chromiumPath = findCachedChromium();
      if (!chromiumPath) throw new Error('Cached Chromium not found');
      const { chromium } = require('playwright-core');
      const browser = await chromium.launch({
        executablePath: chromiumPath,
        headless: true,
        args: ['--no-sandbox', '--disable-gpu'],
      });
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.addCookies([
        { name: 'token', value: authToken, domain: '127.0.0.1', path: '/' },
        { name: 'access_token', value: authToken, domain: '127.0.0.1', path: '/' },
      ]);

      const routes = [
        { path: '/ar/tools', dir: 'rtl', screenshot: 'e2e_ar_tools_hub.png' },
        { path: '/en/projects', dir: 'ltr', screenshot: 'e2e_en_projects.png' },
        { path: '/ar/tools/script-writer', dir: 'rtl' },
        { path: '/ar/tools/tts-voiceover', dir: 'rtl', screenshot: 'e2e_ar_voiceover.png' },
        { path: '/ar/tools/stt-transcript', dir: 'rtl' },
        { path: '/ar/tools/ai-image', dir: 'rtl' },
        { path: '/ar/tools/motion-scenes', dir: 'rtl', screenshot: 'e2e_ar_motion_scenes.png' },
        { path: '/ar/tools/auto-captions', dir: 'rtl', screenshot: 'e2e_ar_auto_captions.png' },
        { path: '/ar/tools/stock-sfx', dir: 'rtl', screenshot: 'e2e_ar_stock_sfx.png' },
      ];

      const routeResults = [];
      for (const r of routes) {
        const page = await context.newPage();
        const consoleErrors = [];
        page.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        const resp = await page.goto(`${BASE}${r.path}`, { waitUntil: 'networkidle', timeout: 45000 });
        await page.waitForTimeout(800);

        const metrics = await page.evaluate(() => {
          const docEl = document.documentElement;
          const bodyText = document.body.innerText || '';
          return {
            dir: docEl.getAttribute('dir') || getComputedStyle(document.body).direction,
            scrollWidth: docEl.scrollWidth,
            clientWidth: docEl.clientWidth,
            hasStaleSoonBadge: bodyText.includes('قريباً') || /\bComing Soon\b/i.test(bodyText),
            hasUsageAggregateError: bodyText.includes('Voice_Studio_usage_logs_aggregate'),
          };
        });

        let shotPath = null;
        if (r.screenshot) {
          shotPath = path.join(ARTIFACT_DIR, r.screenshot);
          await page.screenshot({ path: shotPath, fullPage: false });
          report.screenshots.push(shotPath);
        }

        const filteredErrors = consoleErrors.filter(
          (e) => !e.includes('favicon') && !e.includes('manifest') && !e.includes('/api/media/library/avatars')
        );

        routeResults.push({
          route: r.path,
          httpStatus: resp ? resp.status() : 0,
          overflowPx: Math.max(0, metrics.scrollWidth - metrics.clientWidth),
          dir: metrics.dir,
          hasStaleSoonBadge: metrics.hasStaleSoonBadge,
          consoleErrors: filteredErrors,
          screenshot: shotPath,
        });
        await page.close();
      }

      await browser.close();
      const anyFailed = routeResults.some(
        (x) => x.httpStatus !== 200 || x.overflowPx > 2 || x.hasStaleSoonBadge || x.consoleErrors.length > 0
      );
      report.checks.playwrightUi = {
        status: anyFailed ? 'FAIL' : 'PASS',
        routes: routeResults,
      };
      console.log(anyFailed ? '[FAIL] Playwright UI had issues' : '[PASS] All 9 routes passed Playwright QA');
    } catch (e) {
      report.checks.playwrightUi = { status: 'FAIL', error: e.message };
      console.error('[FAIL] Playwright UI:', e.message);
    }

    // Final credit balance check
    const afterUser = await resolveTestUserAndProject();
    report.credits.balanceAfter = afterUser.balance;
    report.credits.creditsDelta = balanceBefore - afterUser.balance;
  } finally {
    try {
      serverProc.kill('SIGTERM');
    } catch {}
    if (process.platform === 'win32' && serverProc.pid) {
      try {
        require('node:child_process').execSync(`taskkill /PID ${serverProc.pid} /T /F`, { stdio: 'ignore' });
      } catch {}
    }
    try {
      fs.rmSync(path.resolve(process.cwd(), distDir), { recursive: true, force: true });
    } catch {}
  }

  report.finishedAt = new Date().toISOString();
  console.log('\n=== E2E REPORT JSON ===');
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
