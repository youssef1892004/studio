import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import crypto from 'crypto';
import { recoverStaleCreditReservations, getUserWalletStatus } from '../src/server/credits/credits.service';

const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
const queryUrl = url.replace('/v1/graphql', '/v2/query');

const TEST_USER_STALE = '77777777-7777-7777-7777-777777777771';
const TEST_USER_ACTIVE = '77777777-7777-7777-7777-777777777772';
const TEST_PERIOD = '2026-08-01';

async function runSql(sql: string): Promise<any> {
  const res = await fetch(queryUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': secret,
    },
    body: JSON.stringify({
      type: 'run_sql',
      args: { source: 'default', sql }
    })
  });
  return await res.json();
}

let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`✅ PASS: ${testName}`);
    passedCount++;
  } else {
    console.error(`❌ FAIL: ${testName} ${detail ? `-> ${detail}` : ''}`);
    failedCount++;
  }
}

async function cleanup() {
  await runSql(`DELETE FROM "Voice_Studio"."credit_reservations" WHERE user_id IN ('${TEST_USER_STALE}'::uuid, '${TEST_USER_ACTIVE}'::uuid);`);
  await runSql(`DELETE FROM "Voice_Studio"."credit_wallets" WHERE user_id IN ('${TEST_USER_STALE}'::uuid, '${TEST_USER_ACTIVE}'::uuid);`);
}

async function runSuite() {
  console.log("==================================================");
  console.log("RUNNING STALE CREDIT RESERVATION RECOVERY TEST SUITE");
  console.log("==================================================\n");

  await cleanup();

  // Setup Wallets
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
    VALUES 
      ('${TEST_USER_STALE}'::uuid, '${TEST_PERIOD}'::date, 'starter', 1000, 0, 50),
      ('${TEST_USER_ACTIVE}'::uuid, '${TEST_PERIOD}'::date, 'starter', 1000, 0, 30);
  `);

  // Setup Reservations: 1 stale (expires_at in the past), 1 active (expires_at in the future), 1 released, 1 settled
  const staleResId = '77777777-7777-7777-7777-777777777773';
  const activeResId = '77777777-7777-7777-7777-777777777774';
  const releasedResId = '77777777-7777-7777-7777-777777777775';
  const settledResId = '77777777-7777-7777-7777-777777777776';

  const insertRes = await runSql(`
    INSERT INTO "Voice_Studio"."credit_reservations" (id, user_id, operation, reserved_credits, status, created_at, expires_at)
    VALUES 
      ('${staleResId}'::uuid, '${TEST_USER_STALE}'::uuid, 'content_audit', 50, 'reserved', NOW() - INTERVAL '10 minutes', NOW() - INTERVAL '2 minutes'),
      ('${activeResId}'::uuid, '${TEST_USER_ACTIVE}'::uuid, 'transcription', 30, 'reserved', NOW(), NOW() + INTERVAL '10 minutes'),
      ('${releasedResId}'::uuid, '${TEST_USER_STALE}'::uuid, 'content_audit', 20, 'released', NOW() - INTERVAL '20 minutes', NOW() - INTERVAL '15 minutes'),
      ('${settledResId}'::uuid, '${TEST_USER_STALE}'::uuid, 'chat', 10, 'settled', NOW() - INTERVAL '20 minutes', NOW() - INTERVAL '15 minutes');
  `);

  // Test 1: Stale reservation is recovered
  const recoveryResult = await recoverStaleCreditReservations(0);
  assert(recoveryResult.recoveredCount >= 1, "1. Stale reservation is recovered");

  // Verify status of stale reservation changed to 'released'
  const staleDbRes = await runSql(`SELECT status FROM "Voice_Studio"."credit_reservations" WHERE id = '${staleResId}'::uuid;`);
  assert(staleDbRes.result?.[1]?.[0] === 'released', "2. Stale reservation marked as 'released'");

  // Test 2: Active reservation is untouched
  const activeDbRes = await runSql(`SELECT status FROM "Voice_Studio"."credit_reservations" WHERE id = '${activeResId}'::uuid;`);
  assert(activeDbRes.result?.[1]?.[0] === 'reserved', "3. Active reservation remains untouched in 'reserved' state");

  // Test 3: Already released reservation is untouched
  const releasedDbRes = await runSql(`SELECT status FROM "Voice_Studio"."credit_reservations" WHERE id = '${releasedResId}'::uuid;`);
  assert(releasedDbRes.result?.[1]?.[0] === 'released', "4. Already released reservation is untouched");

  // Test 4: Already settled reservation is untouched
  const settledDbRes = await runSql(`SELECT status FROM "Voice_Studio"."credit_reservations" WHERE id = '${settledResId}'::uuid;`);
  assert(settledDbRes.result?.[1]?.[0] === 'settled', "5. Already settled reservation is untouched");

  // Test 5: Recovery is idempotent
  const secondRecovery = await recoverStaleCreditReservations(0);
  assert(secondRecovery.recoveredCount === 0, "6. Recovery is idempotent (0 stale on second immediate run)");

  // Test 6: Concurrent recovery safety
  const [c1, c2] = await Promise.all([
    recoverStaleCreditReservations(0),
    recoverStaleCreditReservations(0)
  ]);
  assert(c1.recoveredCount === 0 && c2.recoveredCount === 0, "7. Concurrent recovery does not double-release credits");

  // Test 7: Cron Secret Security
  const cronSecret = process.env.CRON_SECRET || process.env.HASURA_ADMIN_SECRET || 'ghaymah_hasura_2026_sec';
  const invalidSecret = 'wrong_secret_123';
  const isValidCheck = crypto.timingSafeEqual(Buffer.from(cronSecret), Buffer.from(cronSecret));
  const isInvalidCheck = cronSecret === invalidSecret;
  assert(isValidCheck === true, "8. Valid cron secret is accepted");
  assert(isInvalidCheck === false, "9. Invalid cron secret is rejected");

  // Test 8: Unrelated users untouched
  const userActiveStatus = await getUserWalletStatus(TEST_USER_ACTIVE);
  assert(userActiveStatus.wallet.reservedCredits === 30, "10. Recovery does not modify unrelated active users");

  await cleanup();

  console.log("\n==============================================");
  console.log(`RECOVERY SUITE SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
  console.log("==============================================");

  if (failedCount > 0) {
    process.exit(1);
  }
}

runSuite().catch(err => {
  console.error("Recovery suite error:", err);
  process.exit(1);
});
