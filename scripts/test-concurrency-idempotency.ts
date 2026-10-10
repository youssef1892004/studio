import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import { getUserWalletStatus, reserveCredits, settleCredits, releaseCredits } from '../src/server/credits/credits.service';

const TEST_USER_A = '11111111-1111-1111-1111-111111111111';
const TEST_USER_B = '22222222-2222-2222-2222-222222222222';
const PERIOD = '2026-08-01';

const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
const queryUrl = url.replace('/v1/graphql', '/v2/query');

async function runSql(sql: string) {
  const res = await fetch(queryUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql } })
  });
  return await res.json();
}

async function resetTestWallet(userId: string, monthlyCredits: number = 50, usedCredits: number = 0) {
  const sql = `
    DELETE FROM "Voice_Studio"."credit_ledger" WHERE user_id = '${userId}'::uuid;
    DELETE FROM "Voice_Studio"."credit_reservations" WHERE user_id = '${userId}'::uuid;
    DELETE FROM "Voice_Studio"."credit_wallets" WHERE user_id = '${userId}'::uuid;

    INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
    VALUES ('${userId}'::uuid, '${PERIOD}'::date, 'starter', ${monthlyCredits}, ${usedCredits}, 0);
  `;
  await runSql(sql);
}

async function main() {
  console.log("==================================================");
  console.log("RUNNING CONCURRENCY, IDEMPOTENCY & STALE RECOVERY TEST");
  console.log("==================================================\n");

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, title: string) {
    if (condition) {
      console.log(`✅ PASS: ${title}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${title}`);
      failed++;
    }
  }

  // TEST 1: 10 Simultaneous Requests near limit (User A has 50 credits limit, requests 10 credits each)
  await resetTestWallet(TEST_USER_A, 50, 0);

  console.log("1. Sending 10 simultaneous concurrent requests (10 credits each) to user with 50 credits balance...");
  const promises = Array.from({ length: 10 }).map((_, i) =>
    reserveCredits(TEST_USER_A, 'content_audit', 10)
  );

  const results = await Promise.all(promises);
  const allowedCount = results.filter(r => r.allowed).length;
  const blockedCount = results.filter(r => !r.allowed).length;

  console.log(`Concurrent Results: ${allowedCount} ALLOWED, ${blockedCount} BLOCKED`);
  assert(allowedCount === 5, "10 Simultaneous requests handled with exactly 5 ALLOWED (50 credits limit)");
  assert(blockedCount === 5, "10 Simultaneous requests handled with exactly 5 BLOCKED");

  const walletA = await getUserWalletStatus(TEST_USER_A);
  assert(walletA.wallet.usedCredits + walletA.wallet.reservedCredits === 50, "Total reserved + used credits equals 50");
  assert(walletA.wallet.remainingCredits === 0, "Remaining credits is 0 (No negative balance)");

  // TEST 2: Multi-User Isolation
  await resetTestWallet(TEST_USER_B, 100, 0);
  const resB = await reserveCredits(TEST_USER_B, 'content_audit', 10);
  assert(resB.allowed === true, "User B reservation succeeds independently of User A exhaustion");
  const walletB = await getUserWalletStatus(TEST_USER_B);
  assert(walletB.wallet.remainingCredits === 90, "User B balance remains intact (90 remaining)");

  // TEST 3: Idempotency — Double Settlement
  const reservationToSettle = results.find(r => r.allowed)?.reservationId;
  assert(reservationToSettle !== undefined, "Valid reservation ID retrieved for settlement test");

  if (reservationToSettle) {
    await settleCredits(reservationToSettle, 10, { test: 1 });
    const walletAfterSettle1 = await getUserWalletStatus(TEST_USER_A);

    // Call settle again on the same reservation
    await settleCredits(reservationToSettle, 10, { test: 2 });
    const walletAfterSettle2 = await getUserWalletStatus(TEST_USER_A);

    assert(
      walletAfterSettle1.wallet.usedCredits === walletAfterSettle2.wallet.usedCredits,
      "Double settlement does not deduct or consume credits twice"
    );
  }

  // TEST 4: Idempotency — Double Release
  const reservationToRelease = results.find(r => r.allowed && r.reservationId !== reservationToSettle)?.reservationId;
  assert(reservationToRelease !== undefined, "Valid reservation ID retrieved for release test");

  if (reservationToRelease) {
    await releaseCredits(reservationToRelease, "test_release_1");
    const walletAfterRelease1 = await getUserWalletStatus(TEST_USER_A);

    await releaseCredits(reservationToRelease, "test_release_2");
    const walletAfterRelease2 = await getUserWalletStatus(TEST_USER_A);

    assert(
      walletAfterRelease1.wallet.reservedCredits === walletAfterRelease2.wallet.reservedCredits,
      "Double release does not refund or modify reserved credits twice"
    );
  }

  // TEST 5: State Transition Protection (Settle released reservation / Release settled reservation)
  if (reservationToRelease) {
    // Attempting to settle a released reservation
    await settleCredits(reservationToRelease, 10, { test: "invalid_settle" });
    const walletCheck1 = await getUserWalletStatus(TEST_USER_A);
    assert(walletCheck1.wallet.usedCredits === 10, "Settling a released reservation is safely rejected");
  }

  if (reservationToSettle) {
    // Attempting to release a settled reservation
    await releaseCredits(reservationToSettle, "invalid_release");
    const walletCheck2 = await getUserWalletStatus(TEST_USER_A);
    assert(walletCheck2.wallet.usedCredits === 10, "Releasing a settled reservation is safely rejected");
  }

  // TEST 6: Stale Reservation Recovery
  console.log("\nTesting stale reservation recovery function...");
  const staleSql = `
    SELECT "Voice_Studio".recover_stale_credit_reservations(0);
  `;
  const staleRes = await runSql(staleSql);
  assert(staleRes.result !== undefined, "recover_stale_credit_reservations executed successfully");

  // Cleanup test wallets
  await runSql(`
    DELETE FROM "Voice_Studio"."credit_ledger" WHERE user_id IN ('${TEST_USER_A}'::uuid, '${TEST_USER_B}'::uuid);
    DELETE FROM "Voice_Studio"."credit_reservations" WHERE user_id IN ('${TEST_USER_A}'::uuid, '${TEST_USER_B}'::uuid);
    DELETE FROM "Voice_Studio"."credit_wallets" WHERE user_id IN ('${TEST_USER_A}'::uuid, '${TEST_USER_B}'::uuid);
  `);

  console.log(`\n==============================================`);
  console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log(`==============================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch(err => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
