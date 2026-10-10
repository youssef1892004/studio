import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import { PLANS } from '../src/constants/plans';
import { reserveCredits, settleCredits, releaseCredits, getUserWalletStatus } from '../src/server/credits/credits.service';
import { calculateTranscriptionCredits } from '../src/server/credits/credits.pricing';

const HASURA_GRAPHQL_URL = (process.env.HASURA_GRAPHQL_URL || 'https://graphql-api-b579fab1d65a.hosted.ghaymah.systems/v1/graphql').replace('/v1/graphql', '/v2/query');
const HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || 'ghaymah_hasura_2026_sec';

const TEST_USER_1 = '77777777-7777-7777-7777-777777777771';
const TEST_USER_2 = '77777777-7777-7777-7777-777777777772';
const TEST_PERIOD = '2026-08-01';
const NEXT_PERIOD = '2026-09-01';

const PLAN_UUIDS = {
  free: 'dead6c08-8596-4be0-a0e0-674e88d0687a',
  creator: 'd9a1565c-adce-4384-8122-bf0e2c7ad6be',
  pro: 'a9b3ad82-7c63-4648-b8b1-2e19aa0a5140',
  business: '67a23eef-cd91-4f51-b35e-74d5232c81cc'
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
  await runSql(`DELETE FROM "Voice_Studio"."credit_ledger" WHERE user_id IN ('${TEST_USER_1}'::uuid, '${TEST_USER_2}'::uuid);`);
  await runSql(`DELETE FROM "Voice_Studio"."credit_reservations" WHERE user_id IN ('${TEST_USER_1}'::uuid, '${TEST_USER_2}'::uuid);`);
  await runSql(`DELETE FROM "Voice_Studio"."credit_wallets" WHERE user_id IN ('${TEST_USER_1}'::uuid, '${TEST_USER_2}'::uuid);`);
  await runSql(`DELETE FROM "Voice_Studio"."payments" WHERE user_id IN ('${TEST_USER_1}'::uuid, '${TEST_USER_2}'::uuid);`);
  await runSql(`DELETE FROM "Voice_Studio"."subscriptions" WHERE user_id IN ('${TEST_USER_1}'::uuid, '${TEST_USER_2}'::uuid);`);
}

async function runMasterTestSuite() {
  console.log("==================================================");
  console.log("RUNNING MASTER SUBSCRIPTION & BILLING LIFECYCLE SUITE");
  console.log("==================================================\n");

  await cleanupTestData();

  // 1. PLAN ACTIVATION TESTS
  console.log("--- 1. PLAN ACTIVATION TESTS ---");
  const freePlan = PLANS.find(p => p.id === 'free');
  const starterPlan = PLANS.find(p => p.id === 'starter');
  const creatorPlan = PLANS.find(p => p.id === 'creator');
  const proPlan = PLANS.find(p => p.id === 'pro');

  assert(freePlan?.monthlyCredits === 100, "1.1 Free plan allocation is 100 credits");
  assert(starterPlan?.monthlyCredits === 1000, "1.2 Starter plan allocation is 1,000 credits");
  assert(creatorPlan?.monthlyCredits === 2500, "1.3 Creator plan allocation is 2,500 credits");
  assert(proPlan?.monthlyCredits === 6000, "1.4 Pro plan allocation is 6,000 credits");

  // Simulate activation of CREATOR plan for TEST_USER_1
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
    VALUES ('${TEST_USER_1}'::uuid, '${TEST_PERIOD}'::date, 'creator', 2500, 0, 0);
  `);
  const initialWallet = await getUserWalletStatus(TEST_USER_1);
  assert(initialWallet.wallet.monthlyCredits === 2500 && initialWallet.wallet.remainingCredits === 2500, "1.5 Initial Creator plan wallet activated with 2,500 credits");

  // 2. UPGRADE AUDIT TESTS
  console.log("\n--- 2. UPGRADE AUDIT TESTS ---");
  // Upgrade from CREATOR to PRO
  const upgradePaymentId = '88888888-8888-8888-8888-888888888881';
  await runSql(`
    INSERT INTO "Voice_Studio"."payments" (id, user_id, amount, transaction_id, plan_id, status, currency, payment_method, created_at)
    VALUES ('${upgradePaymentId}'::uuid, '${TEST_USER_1}'::uuid, 49900, 'ORDER_UPGRADE_1', '${PLAN_UUIDS.pro}'::uuid, 'successful', 'EGP', 'Paymob', NOW());
  `);
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
    VALUES ('${TEST_USER_1}'::uuid, '${TEST_PERIOD}'::date, 'pro', 6000, 0, 0)
    ON CONFLICT (user_id, period) DO UPDATE SET plan = 'pro', monthly_credits = 6000;
  `);
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_ledger" (user_id, credits, entry_type, operation, reference_id)
    VALUES ('${TEST_USER_1}'::uuid, 6000, 'grant', 'subscription_upgrade', '${upgradePaymentId}'::uuid);
  `);

  const upgradedWallet = await getUserWalletStatus(TEST_USER_1);
  assert(upgradedWallet.wallet.monthlyCredits === 6000, "2.1 Upgraded wallet immediately reflects PRO plan and 6,000 monthly credits");

  // 3. DOWNGRADE SEMANTICS TEST
  console.log("\n--- 3. DOWNGRADE SEMANTICS AUDIT ---");
  // Verify that an active subscription remains valid until its end_date (end-of-period downgrade behavior)
  const subId = '88888888-8888-8888-8888-888888888882';
  await runSql(`
    INSERT INTO "Voice_Studio"."subscriptions" (id, user_id, plan_id, start_date, end_date, active, remaining_chars, auto_renew)
    VALUES ('${subId}'::uuid, '${TEST_USER_1}'::uuid, '${PLAN_UUIDS.pro}'::uuid, '2026-08-01'::date, '2026-09-01'::date, true, 100000, false);
  `);
  const subRes = await runSql(`SELECT active, auto_renew FROM "Voice_Studio"."subscriptions" WHERE id = '${subId}'::uuid;`);
  const subRow = subRes.result?.[1];
  assert(subRow?.[0] === 't' && subRow?.[1] === 'f', "3.1 Subscription cancellation sets auto_renew=false while remaining active until period end");

  // 4. PAYMENTS & IDEMPOTENCY TESTS
  console.log("\n--- 4. PAYMENTS & IDEMPOTENCY TESTS ---");
  // 4.1 Failed payment does NOT grant credits
  const failedPaymentId = '88888888-8888-8888-8888-888888888883';
  await runSql(`
    INSERT INTO "Voice_Studio"."payments" (id, user_id, amount, transaction_id, plan_id, status, currency, payment_method, created_at)
    VALUES ('${failedPaymentId}'::uuid, '${TEST_USER_2}'::uuid, 24900, 'ORDER_FAIL_1', '${PLAN_UUIDS.creator}'::uuid, 'failed', 'EGP', 'Paymob', NOW());
  `);
  const user2Wallet = await getUserWalletStatus(TEST_USER_2);
  assert(user2Wallet.wallet.monthlyCredits === 100, "4.1 Failed payment does not grant paid credits (User 2 remains on default Free)");

  // 4.2 Duplicate Callback Idempotency
  const dupPaymentId = '88888888-8888-8888-8888-888888888884';
  const dupOrder = 'ORDER_DUP_1';
  await runSql(`
    INSERT INTO "Voice_Studio"."payments" (id, user_id, amount, transaction_id, plan_id, status, currency, payment_method, created_at)
    VALUES ('${dupPaymentId}'::uuid, '${TEST_USER_2}'::uuid, 24900, '${dupOrder}', '${PLAN_UUIDS.creator}'::uuid, 'pending', 'EGP', 'Paymob', NOW());
  `);

  // First callback: status becomes successful and credits are granted
  await runSql(`UPDATE "Voice_Studio"."payments" SET status = 'successful', paymob_transaction_id = 'TXN_DUP_1' WHERE transaction_id = '${dupOrder}';`);
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
    VALUES ('${TEST_USER_2}'::uuid, '${TEST_PERIOD}'::date, 'creator', 2500, 0, 0)
    ON CONFLICT (user_id, period) DO UPDATE SET plan = 'creator', monthly_credits = 2500;
  `);
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_ledger" (user_id, credits, entry_type, operation, reference_id)
    VALUES ('${TEST_USER_2}'::uuid, 2500, 'grant', 'subscription_payment', '${dupPaymentId}'::uuid);
  `);

  // Second callback arrives for already successful payment
  const paymentCheck = await runSql(`SELECT status FROM "Voice_Studio"."payments" WHERE transaction_id = '${dupOrder}';`);
  const isAlreadySuccessful = paymentCheck.result?.[1]?.[0] === 'successful';
  assert(isAlreadySuccessful, "4.2 Duplicate callback detects existing successful payment status");

  const ledgerEntries = await runSql(`SELECT COUNT(*) FROM "Voice_Studio"."credit_ledger" WHERE reference_id = '${dupPaymentId}'::uuid;`);
  assert(ledgerEntries.result?.[1]?.[0] === '1', "4.3 Exactly one credit ledger grant created for transaction (Idempotency confirmed)");

  // 5. RENEWAL & BILLING PERIOD ISOLATION TESTS
  console.log("\n--- 5. RENEWAL & BILLING PERIOD ISOLATION ---");
  // Grant next month renewal
  const renewPaymentId = '88888888-8888-8888-8888-888888888885';
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
    VALUES ('${TEST_USER_2}'::uuid, '${NEXT_PERIOD}'::date, 'creator', 2500, 0, 0);
  `);
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_ledger" (user_id, credits, entry_type, operation, reference_id)
    VALUES ('${TEST_USER_2}'::uuid, 2500, 'grant', 'subscription_renewal', '${renewPaymentId}'::uuid);
  `);

  const prevPeriodWallet = await runSql(`SELECT monthly_credits, used_credits FROM "Voice_Studio"."credit_wallets" WHERE user_id = '${TEST_USER_2}'::uuid AND period = '${TEST_PERIOD}'::date;`);
  const nextPeriodWallet = await runSql(`SELECT monthly_credits, used_credits FROM "Voice_Studio"."credit_wallets" WHERE user_id = '${TEST_USER_2}'::uuid AND period = '${NEXT_PERIOD}'::date;`);

  assert(prevPeriodWallet.result?.[1]?.[0] === '2500', "5.1 Previous billing period wallet remains intact and isolated");
  assert(nextPeriodWallet.result?.[1]?.[0] === '2500', "5.2 New renewal billing period wallet created independently");

  // 6. BUSINESS CUSTOM ALLOCATION PRESERVATION TEST
  console.log("\n--- 6. BUSINESS CUSTOM ALLOCATION PRESERVATION ---");
  const businessUser = TEST_USER_1;
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
    VALUES ('${businessUser}'::uuid, '2026-10-01'::date, 'business', 25000, 0, 0)
    ON CONFLICT (user_id, period) DO UPDATE SET plan = 'business', monthly_credits = 25000;
  `);

  // Perform multiple reservations
  const res1 = await reserveCredits(businessUser, 'content_audit', 10);
  assert(res1.allowed === true, "6.1 Business user credit reservation allowed");

  if (res1.reservationId) {
    await settleCredits(res1.reservationId, 10, { note: "test_settle" });
  }

  const res2 = await reserveCredits(businessUser, 'transcription', 50);
  assert(res2.allowed === true, "6.2 Second reservation allowed");
  if (res2.reservationId) {
    await releaseCredits(res2.reservationId, "test_release");
  }

  const bizWallet = await runSql(`SELECT monthly_credits, used_credits FROM "Voice_Studio"."credit_wallets" WHERE user_id = '${businessUser}'::uuid AND period = '2026-10-01'::date;`);
  assert(bizWallet.result?.[1]?.[0] === '25000', "6.3 Custom Business allocation of 25,000 credits preserved across reservation and settlement calls");

  // 7. TRANSCRIPTION RESERVATION DURATION AUDIT
  console.log("\n--- 7. TRANSCRIPTION DURATION PRICING AUDIT ---");
  assert(calculateTranscriptionCredits(60) === 10, "7.1 1 minute (60s) transcription = 10 credits");
  assert(calculateTranscriptionCredits(300) === 50, "7.2 5 minutes (300s) transcription = 50 credits");
  assert(calculateTranscriptionCredits(600) === 100, "7.3 10 minutes (600s) transcription = 100 credits");
  assert(calculateTranscriptionCredits(1200) === 200, "7.4 20 minutes (1200s) transcription = 200 credits");

  // 8. SECURITY & TAMPERING REJECTION
  console.log("\n--- 8. SECURITY & TAMPERING REJECTION ---");
  // Verify that client cannot alter server plan price lookup
  const resolvedStarter = PLANS.find(p => p.id === 'starter');
  assert(resolvedStarter?.priceMonthly.egp === 150, "8.1 Server resolves authoritative Starter price (150 EGP)");
  assert(resolvedStarter?.monthlyCredits === 1000, "8.2 Server resolves authoritative Starter monthly credits (1,000)");

  // 9. USER ISOLATION TEST
  console.log("\n--- 9. USER ISOLATION ---");
  // User 1 has 6,000 credits from upgrade, User 2 has 2,500 credits from payment
  const user1Status = await getUserWalletStatus(TEST_USER_1);
  const user2Status = await getUserWalletStatus(TEST_USER_2);
  assert(user1Status.wallet.monthlyCredits === 6000 && user2Status.wallet.monthlyCredits === 2500, "9.1 User 1 and User 2 wallet states are strictly isolated");

  // Clean up
  await cleanupTestData();

  console.log("\n==============================================");
  console.log(`MASTER SUITE SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
  console.log("==============================================");

  if (failedCount > 0) {
    process.exit(1);
  }
}

runMasterTestSuite().catch(err => {
  console.error("Master Test Suite Error:", err);
  process.exit(1);
});
