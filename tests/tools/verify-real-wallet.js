const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const repoRoot = process.cwd();
const srcRoot = path.join(repoRoot, 'src');
const ts = require(path.join(repoRoot, 'node_modules/typescript'));
const origResolve = Module._resolveFilename;

Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) {
    return origResolve.call(this, path.join(srcRoot, request.slice(2)), parent, isMain, options);
  }
  return origResolve.call(this, request, parent, isMain, options);
};

require.extensions['.ts'] = function (mod, filename) {
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      resolveJsonModule: true,
    },
    fileName: filename,
  });
  mod._compile(compiled.outputText, filename);
};

function loadDotEnvLocal() {
  const envPath = path.join(repoRoot, '.env.local');
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

async function queryHasuraSql(sql, readOnly = true) {
  const url = (process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '').trim();
  const secret = (process.env.HASURA_ADMIN_SECRET || '').trim();
  const queryUrl = url.replace(/\/v1\/graphql\/?$/, '/v2/query');
  const res = await fetch(queryUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': secret,
    },
    body: JSON.stringify({
      type: 'run_sql',
      args: { source: 'default', sql, read_only: readOnly },
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Hasura HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  return JSON.parse(text);
}

async function runOfflineInvariants() {
  const savedEnv = {
    NODE_ENV: process.env.NODE_ENV,
    TOOLS_ALLOW_DEV_LEDGER: process.env.TOOLS_ALLOW_DEV_LEDGER,
    HASURA_ADMIN_SECRET: process.env.HASURA_ADMIN_SECRET,
    HASURA_GRAPHQL_URL: process.env.HASURA_GRAPHQL_URL,
    NEXT_PUBLIC_HASURA_GRAPHQL_URL: process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL,
  };
  const devLedgerFile = path.join(repoRoot, '.studio-local-assets', 'tools-dev-ledger.json');
  const hadDevLedger = fs.existsSync(devLedgerFile);
  const prevDevLedger = hadDevLedger ? fs.readFileSync(devLedgerFile, 'utf8') : null;

  try {
    const { TOOLS_REGISTRY, getToolById } = require('@/lib/tools/registry');
    assert.equal(getToolById('video-studio')?.jobContract, 'legacy', 'video-studio must be marked legacy');
    assert.equal(getToolById('script-writer')?.jobContract, 'v1', 'script-writer must be marked v1');
    const railSrc = fs.readFileSync(path.join(srcRoot, 'components/tools/GlobalToolsRail.tsx'), 'utf8');
    const shellSrc = fs.readFileSync(path.join(srcRoot, 'components/tools/tool-pages.tsx'), 'utf8');
    assert.ok(railSrc.includes('TOOLS_REGISTRY.map'), 'GlobalToolsRail must read strictly from TOOLS_REGISTRY');
    assert.ok(railSrc.includes('dev-ledger-rail-banner'), 'GlobalToolsRail must show loud dev ledger banner');
    assert.ok(shellSrc.includes('dev-ledger-banner'), 'StandaloneToolShell must show loud dev ledger banner');
    assert.ok(shellSrc.includes('legacy-runner-tag'), 'StandaloneToolShell must show legacy runner tag');
    assert.ok(!railSrc.includes('local_ledger_fallback'), 'Old silent fallback tag must be removed');
    console.log(`[PASS 1] Registry & UI invariants: video-studio=legacy, script-writer=v1, ${TOOLS_REGISTRY.length} total entries, loud dev-ledger & legacy banners present`);

    const store = require('@/server/tools/tools-ledger-store');

    // Non-UUID userId rejected everywhere
    await assert.rejects(
      () => store.getAccountBalanceSnapshot('local-dev-user'),
      (err) => err && err.code === 'WALLET_UNAVAILABLE'
    );
    await assert.rejects(
      () => store.reserveToolCredits({
        userId: 'local-dev-user',
        jobId: store.createToolJobId(),
        toolId: 'script-writer',
        estimatedCredits: 5,
      }),
      (err) => err && err.code === 'WALLET_UNAVAILABLE'
    );

    // Production ignores TOOLS_ALLOW_DEV_LEDGER=true
    process.env.NODE_ENV = 'production';
    process.env.TOOLS_ALLOW_DEV_LEDGER = 'true';
    assert.equal(store.isDevLedgerEnabled(), false, 'Dev ledger must NEVER enable in production');
    delete process.env.HASURA_ADMIN_SECRET;
    delete process.env.HASURA_GRAPHQL_URL;
    delete process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL;

    const validUuid = crypto.randomUUID();
    await assert.rejects(
      () => store.getAccountBalanceSnapshot(validUuid),
      (err) => err && err.code === 'WALLET_UNAVAILABLE'
    );
    const prodBlocked = await store.reserveToolCredits({
      userId: validUuid,
      jobId: store.createToolJobId(),
      toolId: 'script-writer',
      estimatedCredits: 5,
    });
    assert.equal(prodBlocked.allowed, false);
    assert.equal(prodBlocked.error, 'WALLET_UNAVAILABLE');
    assert.equal(fs.existsSync(devLedgerFile), hadDevLedger, 'Silent dev ledger file must NOT be created');

    // Non-production WITHOUT flag also fails closed (no silent fallback)
    process.env.NODE_ENV = 'development';
    delete process.env.TOOLS_ALLOW_DEV_LEDGER;
    assert.equal(store.isDevLedgerEnabled(), false);
    const devBlocked = await store.reserveToolCredits({
      userId: validUuid,
      jobId: store.createToolJobId(),
      toolId: 'script-writer',
      estimatedCredits: 5,
    });
    assert.equal(devBlocked.allowed, false);
    assert.equal(devBlocked.error, 'WALLET_UNAVAILABLE');

    // Explicit dev ledger works only with flag + non-prod + valid UUID
    process.env.TOOLS_ALLOW_DEV_LEDGER = 'true';
    assert.equal(store.isDevLedgerEnabled(), true);
    const devSnap = await store.getAccountBalanceSnapshot(validUuid);
    assert.equal(devSnap.storageBackend, 'dev_ledger');
    assert.equal(devSnap.devLedger, true);
    console.log('[PASS 2] Fail-closed wallet checks: non-UUID rejected, production blocks dev ledger, missing flag fails closed with WALLET_UNAVAILABLE, explicit dev flag gated cleanly');
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (hadDevLedger) {
      fs.writeFileSync(devLedgerFile, prevDevLedger, 'utf8');
    } else if (fs.existsSync(devLedgerFile)) {
      fs.unlinkSync(devLedgerFile);
    }
  }
}

async function runRealWalletProof() {
  const skipReal = process.argv.includes('--offline-only');
  if (skipReal) {
    console.log('[SKIP 3] Real Hasura wallet test skipped (--offline-only)');
    return;
  }

  delete process.env.TOOLS_ALLOW_DEV_LEDGER;
  const store = require('@/server/tools/tools-ledger-store');
  assert.equal(store.isDevLedgerEnabled(), false, 'Real wallet proof must run with dev ledger OFF');

  let testUserId = (process.env.TEST_WALLET_USER_ID || '').trim();
  let testWalletId = '';
  if (!testUserId) {
    const res = await queryHasuraSql(
      `SELECT id, user_id, monthly_credits, used_credits, reserved_credits
         FROM "Voice_Studio"."credit_wallets"
        WHERE (monthly_credits - used_credits - reserved_credits) >= 20
          AND user_id <> '1631a3d7-019c-4fd0-9afa-d7c846156954'::uuid
        ORDER BY updated_at DESC
        LIMIT 1;`,
      true
    );
    const rows = Array.isArray(res?.result) ? res.result.slice(1) : [];
    if (rows.length === 0) {
      throw new Error('No non-super-admin wallet row with >=20 remaining credits found; set TEST_WALLET_USER_ID.');
    }
    testWalletId = String(rows[0][0]);
    testUserId = String(rows[0][1]);
  }

  const { getUserWalletStatus } = require('@/server/credits/credits.service');
  const directStatus = await getUserWalletStatus(testUserId);
  if (!testWalletId && directStatus.wallet.id) testWalletId = directStatus.wallet.id;
  const beforeSnap = await store.getAccountBalanceSnapshot(testUserId);
  assert.equal(beforeSnap.storageBackend, 'account_credits');
  assert.equal(beforeSnap.devLedger, false);
  assert.equal(
    beforeSnap.balance,
    directStatus.wallet.remainingCredits,
    'tools-ledger-store and credits.service must return the exact same balance'
  );
  const balanceBefore = beforeSnap.balance;

  const jobSettleId = store.createToolJobId();
  const reserveAmount = 5;
  const chargedAmount = 3;

  // Scenario A: reserve -> settle (chargedAmount < reserveAmount)
  const resA = await store.reserveToolCredits({
    userId: testUserId,
    jobId: jobSettleId,
    toolId: 'script-writer',
    estimatedCredits: reserveAmount,
  });
  assert.equal(resA.allowed, true, `reserveToolCredits failed: ${resA.error || resA.detail}`);
  assert.equal(resA.storageBackend, 'account_credits');
  assert.equal(resA.balanceBefore, balanceBefore);

  const midA = await store.getAccountBalanceSnapshot(testUserId);
  assert.equal(midA.balance, balanceBefore - reserveAmount, 'Reserved credits must hold immediately in real wallet');

  await store.settleOrReleaseToolCredits({
    userId: testUserId,
    jobId: jobSettleId,
    toolId: 'script-writer',
    reservationId: resA.reservationId,
    reservedCredits: reserveAmount,
    actualChargedCredits: chargedAmount,
    storageBackend: 'account_credits',
    reason: 'verify-real-wallet settled test',
  });

  const afterA = await store.getAccountBalanceSnapshot(testUserId);
  assert.equal(
    afterA.balance,
    balanceBefore - chargedAmount,
    `Expected balanceBefore (${balanceBefore}) - charged (${chargedAmount}) = ${balanceBefore - chargedAmount}, got ${afterA.balance}`
  );
  console.log(
    `[PASS 3a] Real wallet SETTLE (user=${testUserId}): before=${balanceBefore}, reserved=${reserveAmount} (mid=${midA.balance}), charged=${chargedAmount}, after=${afterA.balance}`
  );

  // Scenario B: reserve -> release/refund (failed job)
  const beforeB = afterA.balance;
  const jobFailId = store.createToolJobId();
  const resB = await store.reserveToolCredits({
    userId: testUserId,
    jobId: jobFailId,
    toolId: 'script-writer',
    estimatedCredits: reserveAmount,
  });
  assert.equal(resB.allowed, true, `reserveToolCredits (refund test) failed: ${resB.error || resB.detail}`);
  const midB = await store.getAccountBalanceSnapshot(testUserId);
  assert.equal(midB.balance, beforeB - reserveAmount, 'Reserved credits must hold before refund');

  await store.settleOrReleaseToolCredits({
    userId: testUserId,
    jobId: jobFailId,
    toolId: 'script-writer',
    reservationId: resB.reservationId,
    reservedCredits: reserveAmount,
    actualChargedCredits: 0,
    storageBackend: 'account_credits',
    reason: 'verify-real-wallet refund test',
  });

  const afterB = await store.getAccountBalanceSnapshot(testUserId);
  assert.equal(
    afterB.balance,
    beforeB,
    `Expected refunded job balance to equal exact balanceBefore (${beforeB}), got ${afterB.balance}`
  );
  console.log(
    `[PASS 3b] Real wallet REFUND (user=${testUserId}): before=${beforeB}, reserved=${reserveAmount} (mid=${midB.balance}), refunded=true, after=${afterB.balance}`
  );

  // Cleanup note: restore ONLY the 3-credit test charge if --restore-test-charge is passed
  if (process.argv.includes('--restore-test-charge')) {
    const period = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`;
    await queryHasuraSql(
      `UPDATE "Voice_Studio"."credit_wallets"
          SET used_credits = GREATEST(0, used_credits - ${chargedAmount})
        WHERE user_id = '${testUserId}'::uuid AND period = '${period}'::date;
       DELETE FROM "Voice_Studio"."credit_ledger"
        WHERE user_id = '${testUserId}'::uuid
          AND reference_id IN ('${jobSettleId}'::uuid, '${jobFailId}'::uuid);
       DELETE FROM "Voice_Studio"."credit_reservations"
        WHERE id IN ('${resA.reservationId}'::uuid, '${resB.reservationId}'::uuid);`,
      false
    );
    const restored = await store.getAccountBalanceSnapshot(testUserId);
    assert.equal(
      restored.balance,
      balanceBefore,
      `Expected restored balance (${restored.balance}) to equal original balance (${balanceBefore})`
    );
    console.log(
      `[CLEANUP] wallet_id=${testWalletId || restored.userId} user_id=${testUserId} restored_balance=${restored.balance} original_balance=${balanceBefore}`
    );
  }
}

async function main() {
  loadDotEnvLocal();
  await runOfflineInvariants();
  await runRealWalletProof();
  console.log('=== REAL WALLET & FAIL-CLOSED VERIFICATION PASSED ===');
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
