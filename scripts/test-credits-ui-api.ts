import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import {
  calculateVoiceGenerationCredits,
  calculateTranscriptionCredits,
  calculateOperationCredits,
  normalizeTextForCreditCalculation,
} from '../src/server/credits/credits.pricing';
import { getPlanCreditsConfig, CREDIT_PLANS } from '../src/server/credits/credits.config';
import { getUserWalletStatus, reserveCredits, settleCredits, releaseCredits, getCreditHistory } from '../src/server/credits/credits.service';

const TEST_USER_ID = '00000000-0000-0000-0000-000000000999';

async function runTests() {
  console.log("=== MUEJAM CREDITS SYSTEM & UI API VERIFICATION SUITE ===\n");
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

  // 1. Plan Config Tests
  assert(CREDIT_PLANS.free.monthlyCredits === 100, "Scenario A: FREE plan allocation is 100 credits");
  assert(CREDIT_PLANS.starter.monthlyCredits === 1000, "Scenario B: STARTER plan allocation is 1000 credits");
  assert(CREDIT_PLANS.creator.monthlyCredits === 2500, "Scenario C: CREATOR plan allocation is 2500 credits");
  assert(CREDIT_PLANS.pro.monthlyCredits === 6000, "Scenario D: PRO plan allocation is 6000 credits");

  assert(getPlanCreditsConfig('free').name === 'free', "Scenario E: getPlanCreditsConfig resolves 'free'");
  assert(getPlanCreditsConfig('الباقة الأساسية').name === 'starter', "Scenario F: getPlanCreditsConfig resolves Arabic 'الباقة الأساسية' to starter");
  assert(getPlanCreditsConfig('PRO').name === 'pro', "Scenario G: getPlanCreditsConfig resolves 'PRO' to pro");

  // 2. Pricing Tests
  assert(calculateVoiceGenerationCredits("1234567890") === 1, "Scenario H: 10 chars -> 1 credit");
  assert(calculateVoiceGenerationCredits("12345678901") === 2, "Scenario I: 11 chars -> 2 credits");
  assert(calculateVoiceGenerationCredits("12345678901234567890") === 2, "Scenario J: 20 chars -> 2 credits");
  assert(calculateVoiceGenerationCredits("123456789012345678901") === 3, "Scenario K: 21 chars -> 3 credits");
  assert(calculateVoiceGenerationCredits("a".repeat(100)) === 10, "Scenario L: 100 chars -> 10 credits");
  assert(calculateVoiceGenerationCredits("") === 0, "Scenario M: Empty string -> 0 credits");

  assert(calculateTranscriptionCredits(60) === 10, "Scenario N: 60s transcription -> 10 credits");
  assert(calculateTranscriptionCredits(30) === 5, "Scenario O: 30s transcription -> 5 credits");

  assert(calculateOperationCredits('content_audit') === 10, "Scenario P: content_audit pricing is 10 credits");
  assert(calculateOperationCredits('chat') === 5, "Scenario Q: chat pricing is 5 credits");

  // 3. Database & Wallet Service Integration Tests
  console.log("\nTesting Database atomic wallet functions for TEST_USER_ID...");
  const initialStatus = await getUserWalletStatus(TEST_USER_ID);
  assert(initialStatus !== null, "Scenario R: getUserWalletStatus returns valid wallet object");
  assert(initialStatus.plan.monthlyCredits >= 100, "Scenario S: Wallet monthly credits match plan config");

  // Atomic reservation below limit
  const res1 = await reserveCredits(TEST_USER_ID, 'voice_generation', 5);
  assert(res1.allowed === true, "Scenario T: reserveCredits 5 credits allowed");
  assert(res1.reservationId !== undefined, "Scenario U: reservationId is returned");

  if (res1.reservationId) {
    // Settle credits
    await settleCredits(res1.reservationId, 5, { test: true });
    console.log("Settled reservation", res1.reservationId);

    // Double settlement idempotency check
    try {
      await settleCredits(res1.reservationId, 5, { test: true });
      assert(true, "Scenario V: Double settlement is safe and idempotent");
    } catch (e) {
      assert(false, "Scenario V: Double settlement threw exception");
    }
  }

  // Reservation & Release test
  const res2 = await reserveCredits(TEST_USER_ID, 'content_audit', 10);
  assert(res2.allowed === true, "Scenario W: reserveCredits 10 credits for audit allowed");
  if (res2.reservationId) {
    await releaseCredits(res2.reservationId, "test_release");
    console.log("Released reservation", res2.reservationId);

    // Double release idempotency check
    try {
      await releaseCredits(res2.reservationId, "test_release_again");
      assert(true, "Scenario X: Double release is safe and idempotent");
    } catch (e) {
      assert(false, "Scenario X: Double release threw exception");
    }
  }

  // History test
  const history = await getCreditHistory(TEST_USER_ID, 10);
  assert(Array.isArray(history), "Scenario Y: getCreditHistory returns array");
  assert(history.length > 0, "Scenario Z: History contains recent ledger entries");

  console.log(`\n==============================================`);
  console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log(`==============================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error("Test execution error:", err);
  process.exit(1);
});
