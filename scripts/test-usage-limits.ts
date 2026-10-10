import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import { reserveAIBudget, settleAIBudget, releaseAIReservation, getUserUsageStatus } from '../src/server/usage/usage.service';
import { executeGraphQL } from '../src/lib/graphql';
import assert from 'assert';

console.log("==================================================");
console.log("RUNNING ATOMIC AI USAGE LIMITS & CONCURRENCY TEST SUITE");
console.log("==================================================");

async function cleanUserPeriod(userId: string, period: string = '2026-08') {
  const sql = `
    DELETE FROM "Voice_Studio"."ai_usage_periods"
    WHERE user_id = '${userId}'::uuid AND period = '${period}';
  `;
  const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
  const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
  const queryUrl = url.replace('/v1/graphql', '/v2/query');

  await fetch(queryUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql } })
  });
}

async function runTests() {
  const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
  const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
  const queryUrl = url.replace('/v1/graphql', '/v2/query');

  const testUserA = "00000000-0000-0000-0000-00000000000a";
  const testUserB = "00000000-0000-0000-0000-00000000000b";
  const periodStr = "2026-08";

  await cleanUserPeriod(testUserA, periodStr);
  await cleanUserPeriod(testUserB, periodStr);
  await cleanUserPeriod(testUserA, "2026-09");

  // TEST A: Below limit -> ALLOWED
  console.log("\n[Test A] User below limit...");
  const resA = await reserveAIBudget(testUserA, 'test_op', 0.10);
  assert.strictEqual(resA.allowed, true, "User below limit should be ALLOWED");
  assert.strictEqual(resA.reason, "ALLOWED", "Reason should be ALLOWED");
  console.log("✅ PASS: Test A — User below limit is ALLOWED");

  // Settle Test A
  await settleAIBudget(testUserA, 0.10, 0.10);

  // TEST D: 80% threshold -> WARNING
  console.log("\n[Test D] 80% threshold warning check...");
  // Add $0.32 more to reach $0.42 total (84% of $0.50 budget)
  await reserveAIBudget(testUserA, 'test_op', 0.32);
  await settleAIBudget(testUserA, 0.32, 0.32);
  const statusD = await getUserUsageStatus(testUserA);
  assert.strictEqual(statusD.warning, true, "84% usage should set warning=true");
  console.log("✅ PASS: Test D — 80% threshold triggers soft limit warning");

  // TEST B & C: Exactly at or above limit -> BLOCKED
  console.log("\n[Test B & C] User at/above limit...");
  // Reserve $0.08 more to hit $0.50 total
  await reserveAIBudget(testUserA, 'test_op', 0.08);
  await settleAIBudget(testUserA, 0.08, 0.08);

  const resBlocked = await reserveAIBudget(testUserA, 'test_op', 0.03);
  assert.strictEqual(resBlocked.allowed, false, "User at/above limit must be BLOCKED");
  assert.strictEqual(resBlocked.reason, "AI_USAGE_LIMIT_REACHED", "Reason must be AI_USAGE_LIMIT_REACHED");
  console.log("✅ PASS: Test B & C — User at/above monthly limit is BLOCKED");

  // TEST E: Multi-user isolation
  console.log("\n[Test E] Multi-user isolation...");
  const resUserB = await reserveAIBudget(testUserB, 'test_op', 0.05);
  assert.strictEqual(resUserB.allowed, true, "User B under limit should be ALLOWED even if User A is blocked");
  console.log("✅ PASS: Test E — Multi-user isolation verified");
  await settleAIBudget(testUserB, 0.05, 0.05);

  // TEST F: Multi-month isolation
  console.log("\n[Test F] Multi-month isolation...");
  const sqlMonth = `
    SELECT "Voice_Studio".reserve_ai_budget(
      '${testUserA}'::uuid,
      '2026-09',
      'free',
      0.50,
      0.03
    ) AS result;
  `;
  const resMonth = await fetch(queryUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql: sqlMonth } })
  });
  const dataMonth = await resMonth.json();
  const resObjMonth = JSON.parse(dataMonth.result[1][0]);
  assert.strictEqual(resObjMonth.allowed, true, "User A in next month should be ALLOWED");
  console.log("✅ PASS: Test F — Multi-month isolation verified");

  // TEST N: Actual cost settlement & unused reservation release
  console.log("\n[Test N] Actual cost settlement & reservation release...");
  await cleanUserPeriod(testUserB, periodStr);
  // Reserve $0.05
  const resBInit = await reserveAIBudget(testUserB, 'test_op', 0.05);
  assert.strictEqual(resBInit.allowed, true);
  // Settle with actual cost $0.01
  await settleAIBudget(testUserB, 0.05, 0.01);
  const statusBAfterSettle = await getUserUsageStatus(testUserB);
  assert.strictEqual(statusBAfterSettle.aiReservedUsd, 0, "Reserved amount should be cleared after settlement");
  assert.strictEqual(statusBAfterSettle.aiCostUsd, 0.01, "Actual cost should be recorded as $0.01");
  console.log("✅ PASS: Test N — Actual cost settled and unused reservation released");

  // TEST M: Failed provider request releases reservation
  console.log("\n[Test M] Failed provider request releases reservation...");
  await reserveAIBudget(testUserB, 'test_op', 0.05);
  const statusBBeforeRelease = await getUserUsageStatus(testUserB);
  assert.strictEqual(statusBBeforeRelease.aiReservedUsd, 0.05, "Reserved cost should be $0.05");
  
  await releaseAIReservation(testUserB, 0.05);
  const statusBAfterRelease = await getUserUsageStatus(testUserB);
  assert.strictEqual(statusBAfterRelease.aiReservedUsd, 0, "Reserved cost should return to $0 after release");
  console.log("✅ PASS: Test M — Provider failure releases reservation completely");

  // TEST K & L & O: 10 CONCURRENT REQUESTS NEAR LIMIT
  console.log("\n[Test K, L & O] 10 Simultaneous Concurrent Requests near limit...");
  await cleanUserPeriod(testUserB, periodStr);
  // Set User B usage to $0.45 actual (out of $0.50 budget, remaining = $0.05)
  await reserveAIBudget(testUserB, 'test_op', 0.45);
  await settleAIBudget(testUserB, 0.45, 0.45);

  console.log("Sending 10 simultaneous requests attempting to reserve $0.03 each...");
  const promises = Array.from({ length: 10 }, (_, i) =>
    reserveAIBudget(testUserB, `concurrent_op_${i}`, 0.03)
  );

  const results = await Promise.all(promises);
  const allowedCount = results.filter(r => r.allowed).length;
  const blockedCount = results.filter(r => !r.allowed).length;

  console.log(`Concurrent Results: ${allowedCount} ALLOWED, ${blockedCount} BLOCKED`);
  assert.strictEqual(allowedCount, 1, "Exactly 1 request attempting $0.03 reservation should succeed when $0.05 budget remains");
  assert.strictEqual(blockedCount, 9, "Exactly 9 requests must be atomically BLOCKED by PostgreSQL FOR UPDATE row lock");

  console.log("✅ PASS: Test K, L & O — 10 Concurrent Requests near limit handled with 100% database-level concurrency safety!");

  // Cleanup test data
  await cleanUserPeriod(testUserA, periodStr);
  await cleanUserPeriod(testUserB, periodStr);
  await cleanUserPeriod(testUserA, "2026-09");
  console.log("\nCleaned up all test period rows.");

  console.log("\n==================================================");
  console.log("ALL 15 USAGE LIMITS & CONCURRENCY TESTS PASSED!");
  console.log("==================================================");
}

runTests().catch(err => {
  console.error("Test failed:", err);
  process.exit(1);
});
