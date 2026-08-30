import { calculateDeepSeekCost, DeepSeekUsage } from '../src/server/ai/usage';
import assert from 'assert';

console.log("==================================================");
console.log("RUNNING AI USAGE COST CALCULATION TEST SUITE");
console.log("==================================================");

// Requirement 8 test values:
const testUsage: DeepSeekUsage = {
  prompt_tokens: 10000,
  completion_tokens: 1500,
  total_tokens: 11500,
  prompt_cache_hit_tokens: 1000,
  prompt_cache_miss_tokens: 9000,
};

const cost = calculateDeepSeekCost(testUsage);

console.log("Input Cache Hit Cost:  ", cost.inputCacheHitCost);
console.log("Input Cache Miss Cost: ", cost.inputCacheMissCost);
console.log("Output Cost:           ", cost.outputCost);
console.log("Total Cost:            ", cost.totalCost);

const EPSILON = 1e-9;

assert(Math.abs(cost.inputCacheHitCost - 0.000003625) < EPSILON, `Expected cache hit cost 0.000003625, got ${cost.inputCacheHitCost}`);
console.log("✅ PASS: Cache Hit Input Cost ($0.000003625)");

assert(Math.abs(cost.inputCacheMissCost - 0.003915) < EPSILON, `Expected cache miss cost 0.003915, got ${cost.inputCacheMissCost}`);
console.log("✅ PASS: Cache Miss Input Cost ($0.003915)");

assert(Math.abs(cost.outputCost - 0.001305) < EPSILON, `Expected output cost 0.001305, got ${cost.outputCost}`);
console.log("✅ PASS: Output Cost ($0.001305)");

assert(Math.abs(cost.totalCost - 0.005223625) < EPSILON, `Expected total cost 0.005223625, got ${cost.totalCost}`);
console.log("✅ PASS: Total Cost ($0.005223625)");

// Test Null/Undefined fallback
const emptyCost = calculateDeepSeekCost(null);
assert.strictEqual(emptyCost.totalCost, 0, "Null usage returns 0 cost");
console.log("✅ PASS: Null/Undefined usage fallback");

console.log("\n==================================================");
console.log("ALL DEEPSEEK V4 PRO COST CALCULATION TESTS PASSED!");
console.log("==================================================");
