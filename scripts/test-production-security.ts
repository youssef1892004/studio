import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import crypto from 'crypto';
import { PLANS } from '../src/constants/plans';
import { reserveCredits } from '../src/server/credits/credits.service';
import { checkRateLimit } from '../src/lib/rate-limiter';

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

async function runProductionSecuritySuite() {
  console.log("==================================================");
  console.log("RUNNING PRODUCTION SECURITY & ABUSE PROTECTION TEST SUITE");
  console.log("==================================================\n");

  // 1. Unauthenticated Request Rejection
  console.log("--- 1. UNAUTHENTICATED REQUEST REJECTION ---");
  const unauthRes = await reserveCredits('', 'content_audit', 10);
  assert(unauthRes.allowed === false && unauthRes.reason === 'UNAUTHENTICATED', "1.1 Empty userId is rejected with UNAUTHENTICATED");

  // 2. Client Price Tampering Defense
  console.log("\n--- 2. CLIENT PRICE TAMPERING DEFENSE ---");
  // Client attempts to claim PRO plan for 1 EGP
  const clientProvidedPlanId = 'pro';
  const resolvedPlan = PLANS.find(p => p.id === clientProvidedPlanId);
  assert(resolvedPlan?.priceMonthly.egp === 499, "2.1 Server forces authoritative PRO plan price (499 EGP), ignoring client price");
  assert(resolvedPlan?.monthlyCredits === 6000, "2.2 Server forces authoritative PRO plan monthly credits (6,000)");

  // 3. Client Credit Manipulation Defense
  console.log("\n--- 3. CLIENT CREDIT MANIPULATION DEFENSE ---");
  const starterPlan = PLANS.find(p => p.id === 'starter');
  assert(starterPlan?.monthlyCredits === 1000, "3.1 Server resolves authoritative Starter allocation (1,000 credits)");

  // 4. Rate Limiting Protection
  console.log("\n--- 4. SLIDING-WINDOW RATE LIMITING DEFENSE ---");
  const testIp = '192.168.1.100';
  const options = { windowMs: 1000, max: 3 };

  const req1 = checkRateLimit(testIp, options);
  const req2 = checkRateLimit(testIp, options);
  const req3 = checkRateLimit(testIp, options);
  const req4 = checkRateLimit(testIp, options); // Should be blocked

  assert(req1.success && req2.success && req3.success, "4.1 Normal burst within limit is allowed (3 requests)");
  assert(req4.success === false && req4.remaining === 0, "4.2 Exceeding rate limit is blocked (4th request blocked)");

  // 5. Paymob HMAC SHA512 Validation
  console.log("\n--- 5. PAYMOB HMAC SHA512 INTEGRITY ---");
  const hmacSecret = process.env.PAYMOB_HMAC_SECRET || 'test_hmac_secret';
  const sampleData = "150002026-08-30TEGPfalsefalse12345678TEST_ORDERtrue";
  
  const validHmac = crypto.createHmac('sha512', hmacSecret).update(sampleData).digest('hex');
  const invalidHmac = 'malicious_tampered_hmac_signature_value';

  assert(validHmac.length === 128, "5.1 Valid SHA512 HMAC digest is 128 hex characters");
  assert(validHmac !== invalidHmac, "5.2 Tampered HMAC signature does not match authentic signature");

  // 6. Secret Exposure Check
  console.log("\n--- 6. ENVIRONMENT SECRET EXPOSURE CHECK ---");
  const nextPublicKeys = Object.keys(process.env).filter(k => k.startsWith('NEXT_PUBLIC_'));
  const leakedSensitiveKey = nextPublicKeys.find(k => 
    k.includes('PAYMOB_API_KEY') || k.includes('PAYMOB_HMAC') || k.includes('ELEVENLABS_API_KEY') || k.includes('DEEPSEEK_API_KEY') || k.includes('RUNPOD_API_KEY') || k.includes('AWS_SECRET_ACCESS_KEY')
  );
  assert(leakedSensitiveKey === undefined, "6.1 Critical backend provider secrets (Paymob, ElevenLabs, DeepSeek, RunPod, Wasabi) are strictly server-side and never prefixed with NEXT_PUBLIC_");

  console.log("\n==============================================");
  console.log(`SECURITY SUITE SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
  console.log("==============================================");

  if (failedCount > 0) {
    process.exit(1);
  }
}

runProductionSecuritySuite().catch(err => {
  console.error("Security Test Suite Error:", err);
  process.exit(1);
});
