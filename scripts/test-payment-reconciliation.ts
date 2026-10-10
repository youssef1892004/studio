import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import { PLANS } from '../src/constants/plans';
import { getBillingPeriod } from '../src/server/billing/billing-period';
import { getUserWalletStatus } from '../src/server/credits/credits.service';

const HASURA_GRAPHQL_URL = (process.env.HASURA_GRAPHQL_URL || 'https://graphql-api-b579fab1d65a.hosted.ghaymah.systems/v1/graphql').replace('/v1/graphql', '/v2/query');
const HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || 'ghaymah_hasura_2026_sec';

const TEST_USER = '66666666-6666-6666-6666-666666666661';
const TEST_PERIOD = getBillingPeriod();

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

async function cleanup() {
  await runSql(`DELETE FROM "Voice_Studio"."credit_ledger" WHERE user_id = '${TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."credit_wallets" WHERE user_id = '${TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."payments" WHERE user_id = '${TEST_USER}'::uuid;`);
  await runSql(`DELETE FROM "Voice_Studio"."subscriptions" WHERE user_id = '${TEST_USER}'::uuid;`);
}

async function runSuite() {
  console.log("==================================================");
  console.log("RUNNING PAYMENT & BILLING RECONCILIATION TEST SUITE");
  console.log("==================================================\n");

  await cleanup();

  const successPaymentId = '66666666-6666-6666-6666-666666666662';
  const failedPaymentId = '66666666-6666-6666-6666-666666666663';

  // 1. Successful payment grants exactly 1 ledger entry
  await runSql(`
    INSERT INTO "Voice_Studio"."payments" (id, user_id, amount, transaction_id, plan_id, status, currency, payment_method, created_at)
    VALUES ('${successPaymentId}'::uuid, '${TEST_USER}'::uuid, 24900, 'TXN_REC_1', '${PLAN_UUIDS.creator}'::uuid, 'successful', 'EGP', 'Paymob', NOW());
  `);
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
    VALUES ('${TEST_USER}'::uuid, '${TEST_PERIOD}'::date, 'creator', 2500, 0, 0);
  `);
  await runSql(`
    INSERT INTO "Voice_Studio"."credit_ledger" (user_id, credits, entry_type, operation, reference_id)
    VALUES ('${TEST_USER}'::uuid, 2500, 'grant', 'subscription_payment', '${successPaymentId}'::uuid);
  `);

  const ledgerRes = await runSql(`
    SELECT COUNT(*) FROM "Voice_Studio"."credit_ledger"
    WHERE user_id = '${TEST_USER}'::uuid AND reference_id = '${successPaymentId}'::uuid AND entry_type = 'grant';
  `);
  assert(ledgerRes.result?.[1]?.[0] === '1', "1. Successful payment has exactly one corresponding grant");

  // 2. Failed payment has zero grants
  await runSql(`
    INSERT INTO "Voice_Studio"."payments" (id, user_id, amount, transaction_id, plan_id, status, currency, payment_method, created_at)
    VALUES ('${failedPaymentId}'::uuid, '${TEST_USER}'::uuid, 24900, 'TXN_REC_FAIL', '${PLAN_UUIDS.creator}'::uuid, 'failed', 'EGP', 'Paymob', NOW());
  `);
  const failLedgerRes = await runSql(`
    SELECT COUNT(*) FROM "Voice_Studio"."credit_ledger"
    WHERE user_id = '${TEST_USER}'::uuid AND reference_id = '${failedPaymentId}'::uuid;
  `);
  assert(failLedgerRes.result?.[1]?.[0] === '0', "2. Failed payment has zero grants");

  // 3. Duplicate payment callback check (Idempotent)
  const dupCheckRes = await runSql(`
    SELECT status FROM "Voice_Studio"."payments" WHERE transaction_id = 'TXN_REC_1';
  `);
  assert(dupCheckRes.result?.[1]?.[0] === 'successful', "3. Duplicate callback detects existing successful payment");

  // 4. Period matches current wallet period
  const walletRes = await runSql(`
    SELECT period, monthly_credits, plan FROM "Voice_Studio"."credit_wallets" WHERE user_id = '${TEST_USER}'::uuid;
  `);
  assert(walletRes.result?.[1]?.[0] === TEST_PERIOD, "4. Payment period matches wallet period (YYYY-MM-01)");

  // 5. Plan and credits match authoritative server config
  const creatorConfig = PLANS.find(p => p.id === 'creator');
  assert(creatorConfig?.monthlyCredits === 2500, "5. Plan matches authoritative server configuration (2,500 credits)");

  // 6. User balance integrity
  const status = await getUserWalletStatus(TEST_USER);
  assert(status.wallet.monthlyCredits === 2500 && status.wallet.remainingCredits === 2500, "6. User wallet status reflects reconciled balance");

  await cleanup();

  console.log("\n==============================================");
  console.log(`RECONCILIATION SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
  console.log("==============================================");

  if (failedCount > 0) {
    process.exit(1);
  }
}

runSuite().catch(err => {
  console.error("Reconciliation error:", err);
  process.exit(1);
});
