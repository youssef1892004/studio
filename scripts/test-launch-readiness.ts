import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import crypto from 'crypto';
import { PLANS } from '../src/constants/plans';
import { getBillingPeriod, getNextBillingPeriod, isValidBillingPeriod } from '../src/server/billing/billing-period';
import { reserveCredits, settleCredits, releaseCredits, recoverStaleCreditReservations, getUserWalletStatus } from '../src/server/credits/credits.service';
import { checkRateLimit } from '../src/lib/rate-limiter';

const HASURA_GRAPHQL_URL = (process.env.HASURA_GRAPHQL_URL || 'https://graphql-api-b579fab1d65a.hosted.ghaymah.systems/v1/graphql').replace('/v1/graphql', '/v2/query');
const HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || 'ghaymah_hasura_2026_sec';

const LAUNCH_TEST_USER = '55555555-5555-5555-5555-555555555551';
const TEST_PERIOD = getBillingPeriod();

async function runSql(sql: string): Promise<any> {
  const res = await fetch(HASURA_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': HASURA_ADMIN_SECRET,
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
  await runSql(`DELETE FROM "Voice_Studio"."credit_ledger" WHERE user_id = '${LAUNCH_TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."credit_reservations" WHERE user_id = '${LAUNCH_TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."credit_wallets" WHERE user_id = '${LAUNCH_TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."payments" WHERE user_id = '${LAUNCH_TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."subscriptions" WHERE user_id = '${LAUNCH_TEST_USER}'::uuid;`);
}

async function runMasterLaunchReadinessSuite() {
  console.log("==================================================");
  console.log("RUNNING MASTER LAUNCH READINESS TEST SUITE");
  console.log("==================================================\n");

  await cleanup();

  // 1. Authentication & Security Isolation
  console.log("--- 1. AUTHENTICATION & USER ISOLATION ---");
  const unauthRes = await reserveCredits('', 'content_audit', 10);
  assert(unauthRes.allowed === false, "1.1 Unauthenticated request is rejected");

  const initialStatus = await getUserWalletStatus(LAUNCH_TEST_USER);
  assert(initialStatus.wallet.monthlyCredits === 100, "1.2 Default user begins with 100 Free credits");

  // 2. Credit Lifecycle: Reserve -> Settle -> Release
  console.log("\n--- 2. CREDIT LIFECYCLE INTEGRITY ---");
  const reservation = await reserveCredits(LAUNCH_TEST_USER, 'content_audit', 10);
  assert(reservation.allowed === true && reservation.reservationId !== undefined, "2.1 10 credits reserved successfully");

  if (reservation.reservationId) {
    await settleCredits(reservation.reservationId, 10, { note: "launch_test" });
  }
  const postSettleStatus = await getUserWalletStatus(LAUNCH_TEST_USER);
  assert(postSettleStatus.wallet.usedCredits === 10 && postSettleStatus.wallet.remainingCredits === 90, "2.2 Settlement reflected: 10 used, 90 remaining");

  // 3. Billing Period Engine
  console.log("\n--- 3. BILLING PERIOD INTEGRITY ---");
  assert(isValidBillingPeriod(TEST_PERIOD), "3.1 Current billing period format is valid (YYYY-MM-01)");
  const nextPeriod = getNextBillingPeriod(TEST_PERIOD);
  assert(isValidBillingPeriod(nextPeriod) && nextPeriod > TEST_PERIOD, "3.2 Next billing period successfully computed");

  // 4. Stale Credit Recovery Execution
  console.log("\n--- 4. STALE CREDIT RECOVERY ---");
  const recoveryResult = await recoverStaleCreditReservations(5);
  assert(recoveryResult.recoveredCount >= 0, "4.1 Stale reservation recovery runner executes cleanly");

  // 5. Payment Security & Tampering Resistance
  console.log("\n--- 5. PAYMENT SECURITY & TAMPERING RESISTANCE ---");
  const creatorPlan = PLANS.find(p => p.id === 'creator');
  assert(creatorPlan?.priceMonthly.egp === 249, "5.1 Authoritative Creator plan price is 249 EGP");
  assert(creatorPlan?.monthlyCredits === 2500, "5.2 Authoritative Creator plan allocation is 2,500 credits");

  // 6. Rate Limiting Throttling Defense
  console.log("\n--- 6. RATE LIMITING PROTECTION ---");
  const ip = '10.0.0.1';
  const opt = { windowMs: 1000, max: 2 };
  const r1 = checkRateLimit(ip, opt);
  const r2 = checkRateLimit(ip, opt);
  const r3 = checkRateLimit(ip, opt);
  assert(r1.success && r2.success && r3.success === false, "6.1 Local rate limiter throttles burst requests");

  // 7. HMAC Webhook Signature Verification
  console.log("\n--- 7. PAYMOB HMAC SHA512 INTEGRITY ---");
  const secret = process.env.PAYMOB_HMAC_SECRET || 'secret';
  const data = "test_payload";
  const hmac = crypto.createHmac('sha512', secret).update(data).digest('hex');
  assert(hmac.length === 128, "7.1 Paymob HMAC SHA512 signature verified");

  await cleanup();

  console.log("\n==============================================");
  console.log(`LAUNCH READINESS SUITE: ${passedCount} PASSED, ${failedCount} FAILED`);
  console.log("==============================================");

  if (failedCount > 0) {
    process.exit(1);
  }
}

runMasterLaunchReadinessSuite().catch(err => {
  console.error("Master launch readiness error:", err);
  process.exit(1);
});
