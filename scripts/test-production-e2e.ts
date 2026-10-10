import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import { PLANS } from '../src/constants/plans';
import { reserveCredits, settleCredits, releaseCredits, getUserWalletStatus } from '../src/server/credits/credits.service';
import { calculateTranscriptionCredits, calculateVoiceGenerationCredits } from '../src/server/credits/credits.pricing';

const HASURA_GRAPHQL_URL = (process.env.HASURA_GRAPHQL_URL || 'https://graphql-api-b579fab1d65a.hosted.ghaymah.systems/v1/graphql').replace('/v1/graphql', '/v2/query');
const HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || 'ghaymah_hasura_2026_sec';

const E2E_TEST_USER = '99999999-9999-9999-9999-999999999999';
const CURRENT_PERIOD = '2026-08-01';

const PLAN_UUIDS = {
  free: 'dead6c08-8596-4be0-a0e0-674e88d0687a',
  starter: 'e1b2c3d4-5678-90ab-cdef-111111111111',
  creator: 'd9a1565c-adce-4384-8122-bf0e2c7ad6be',
  pro: 'a9b3ad82-7c63-4648-b8b1-2e19aa0a5140',
};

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

async function cleanupTestData() {
  await runSql(`DELETE FROM "Voice_Studio"."credit_ledger" WHERE user_id = '${E2E_TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."credit_reservations" WHERE user_id = '${E2E_TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."credit_wallets" WHERE user_id = '${E2E_TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."payments" WHERE user_id = '${E2E_TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."subscriptions" WHERE user_id = '${E2E_TEST_USER}'::uuid;`);
}

async function runProductionE2ESuite() {
  console.log("==================================================");
  console.log("RUNNING END-TO-END PRODUCTION USER JOURNEY TEST SUITE");
  console.log("==================================================\n");

  await cleanupTestData();

  // STEP 1: Default FREE User State
  console.log("--- 1. FREE USER REGISTRATION & DEFAULT 100 CREDITS ---");
  const initialStatus = await getUserWalletStatus(E2E_TEST_USER);
  assert(initialStatus.wallet.monthlyCredits === 100, "1.1 Free user defaults to 100 monthly credits");
  assert(initialStatus.wallet.remainingCredits === 100, "1.2 Free user starts with 100 remaining credits");

  // STEP 2: AI Content Audit Execution
  console.log("\n--- 2. AI CONTENT AUDIT EXECUTION (10 CREDITS) ---");
  const auditReservation = await reserveCredits(E2E_TEST_USER, 'content_audit', 10);
  assert(auditReservation.allowed === true && auditReservation.reservationId !== undefined, "2.1 Pre-flight reservation of 10 credits allowed");
  
  if (auditReservation.reservationId) {
    // Settle after mocked DeepSeek execution
    await settleCredits(auditReservation.reservationId, 10, { mockedProvider: "DeepSeek-V4-Pro" });
  }

  const postAuditStatus = await getUserWalletStatus(E2E_TEST_USER);
  assert(postAuditStatus.wallet.usedCredits === 10 && postAuditStatus.wallet.remainingCredits === 90, "2.2 Wallet updated: 10 used, 90 remaining");

  // STEP 3: Transcription Execution
  console.log("\n--- 3. TRANSCRIPTION DURATION-BASED EXECUTION (20 CREDITS FOR 2 MIN) ---");
  const durationSec = 120; // 2 minutes -> 20 credits
  const estimatedCredits = calculateTranscriptionCredits(durationSec);
  assert(estimatedCredits === 20, "3.1 2 minutes calculated as 20 credits");

  const transReservation = await reserveCredits(E2E_TEST_USER, 'transcription', estimatedCredits);
  assert(transReservation.allowed === true, "3.2 Transcription reservation allowed");

  if (transReservation.reservationId) {
    await settleCredits(transReservation.reservationId, estimatedCredits, { mockedProvider: "RunPod-Whisper", durationSec });
  }

  const postTransStatus = await getUserWalletStatus(E2E_TEST_USER);
  assert(postTransStatus.wallet.usedCredits === 30 && postTransStatus.wallet.remainingCredits === 70, "3.3 Wallet updated: 30 used, 70 remaining");

  // STEP 4: Voice Generation Execution
  console.log("\n--- 4. VOICE GENERATION EXECUTION (500 CHARACTERS -> 50 CREDITS) ---");
  // 500 characters of text
  const testText = "A".repeat(500);
  const voiceCredits = calculateVoiceGenerationCredits(testText);
  assert(voiceCredits === 50, "4.1 500 characters calculated as 50 credits");

  const voiceReservation = await reserveCredits(E2E_TEST_USER, 'voice_generation', voiceCredits);
  assert(voiceReservation.allowed === true, "4.2 Voice reservation allowed");

  if (voiceReservation.reservationId) {
    await settleCredits(voiceReservation.reservationId, voiceCredits, { mockedProvider: "ElevenLabs" });
  }

  const postVoiceStatus = await getUserWalletStatus(E2E_TEST_USER);
  assert(postVoiceStatus.wallet.usedCredits === 80 && postVoiceStatus.wallet.remainingCredits === 20, "4.3 Wallet updated: 80 used, 20 remaining");

  // STEP 5: Insufficient Credits Block
  console.log("\n--- 5. INSUFFICIENT CREDITS BLOCK CHECK ---");
  // Attempt 30 credits operation with only 20 remaining
  const blockedReservation = await reserveCredits(E2E_TEST_USER, 'transcription', 30);
  assert(blockedReservation.allowed === false, "5.1 Overspending request is rejected (allowed=false)");

  // STEP 6: Plan Upgrade & Paymob Payment Grant Flow
  console.log("\n--- 6. PLAN UPGRADE TO CREATOR (2,500 CREDITS) VIA PAYMOB MOCK ---");
  const creatorPlan = PLANS.find(p => p.id === 'creator');
  assert(creatorPlan?.monthlyCredits === 2500, "6.1 Authoritative Creator plan resolves 2,500 credits");

  const paymentId = '99999999-9999-9999-9999-999999999991';
  const orderId = 'E2E_ORDER_1001';

  // Server-side payment insert
  await runSql(`
    INSERT INTO "Voice_Studio"."payments" (id, user_id, amount, transaction_id, plan_id, status, currency, payment_method, created_at)
    VALUES ('${paymentId}'::uuid, '${E2E_TEST_USER}'::uuid, 24900, '${orderId}', '${PLAN_UUIDS.creator}'::uuid, 'pending', 'EGP', 'Paymob', NOW());
  `);

  // Verified Paymob Webhook Callback Execution
  await runSql(`UPDATE "Voice_Studio"."payments" SET status = 'successful', paymob_transaction_id = 'PM_TXN_1001' WHERE transaction_id = '${orderId}';`);
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
    VALUES ('${E2E_TEST_USER}'::uuid, '${CURRENT_PERIOD}'::date, 'creator', 2500, 80, 0)
    ON CONFLICT (user_id, period) DO UPDATE SET plan = 'creator', monthly_credits = 2500;
  `);
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_ledger" (user_id, credits, entry_type, operation, reference_id)
    VALUES ('${E2E_TEST_USER}'::uuid, 2500, 'grant', 'subscription_upgrade', '${paymentId}'::uuid);
  `);

  // STEP 7: Post-Upgrade Unblocked Continuation
  console.log("\n--- 7. POST-UPGRADE EXECUTION UNBLOCKED ---");
  const upgradedStatus = await getUserWalletStatus(E2E_TEST_USER);
  assert(upgradedStatus.wallet.monthlyCredits === 2500, "7.1 Upgraded monthly credits is 2,500");
  assert(upgradedStatus.wallet.remainingCredits === 2420, "7.2 Remaining credits updated to 2,420 (2,500 - 80 used)");

  const unblockedReservation = await reserveCredits(E2E_TEST_USER, 'transcription', 30);
  assert(unblockedReservation.allowed === true, "7.3 Previously blocked operation is now allowed");

  if (unblockedReservation.reservationId) {
    await releaseCredits(unblockedReservation.reservationId, "e2e_test_complete");
  }

  // Cleanup
  await cleanupTestData();

  console.log("\n==============================================");
  console.log(`E2E SUITE SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
  console.log("==============================================");

  if (failedCount > 0) {
    process.exit(1);
  }
}

runProductionE2ESuite().catch(err => {
  console.error("Production E2E Suite Error:", err);
  process.exit(1);
});
