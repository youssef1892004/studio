import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import { recordAIUsage, calculateDeepSeekCost } from '../src/server/ai/usage';
import { executeGraphQL } from '../src/lib/graphql';
import assert from 'assert';

console.log("==================================================");
console.log("RUNNING REAL HASURA AI USAGE INTEGRATION TEST");
console.log("==================================================");

async function runTest() {
  const testUserId = "00000000-0000-0000-0000-000000000001";
  const testProjectId = "00000000-0000-0000-0000-000000000002";
  const operation = "test_content_audit";
  const model = "deepseek-v4-pro";

  const usage = {
    prompt_tokens: 10000,
    completion_tokens: 1500,
    total_tokens: 11500,
    prompt_cache_hit_tokens: 1000,
    prompt_cache_miss_tokens: 9000,
  };

  const expectedCost = calculateDeepSeekCost(usage);

  console.log("Recording test AI usage into Hasura...");
  await recordAIUsage({
    userId: testUserId,
    projectId: testProjectId,
    operation,
    model,
    usage,
  });

  console.log("Verifying record in Voice_Studio_ai_usage...");
  const query = `
    query GetTestUsage($userId: uuid!) {
      Voice_Studio_ai_usage(
        where: { user_id: { _eq: $userId }, operation: { _eq: "test_content_audit" } },
        order_by: { created_at: desc },
        limit: 1
      ) {
        id
        user_id
        project_id
        operation
        model
        prompt_tokens
        completion_tokens
        total_tokens
        prompt_cache_hit_tokens
        prompt_cache_miss_tokens
        input_cache_hit_cost_usd
        input_cache_miss_cost_usd
        output_cost_usd
        total_cost_usd
        created_at
      }
    }
  `;

  const res = await executeGraphQL<any>({ query, variables: { userId: testUserId } });

  if (res.errors) {
    console.error("[GraphQL Query Error]:", res.errors);
    process.exit(1);
  }

  const records = res.data?.Voice_Studio_ai_usage || [];
  assert(records.length > 0, "Expected to find inserted ai_usage record in Hasura");

  const latestRecord = records[0];
  console.log("Retrieved Record from Hasura:", JSON.stringify(latestRecord, null, 2));

  assert.strictEqual(latestRecord.user_id, testUserId, "user_id matches");
  assert.strictEqual(latestRecord.project_id, testProjectId, "project_id matches");
  assert.strictEqual(latestRecord.operation, operation, "operation matches");
  assert.strictEqual(latestRecord.model, model, "model matches");
  assert.strictEqual(latestRecord.prompt_tokens, 10000, "prompt_tokens matches");
  assert.strictEqual(latestRecord.completion_tokens, 1500, "completion_tokens matches");
  assert.strictEqual(latestRecord.total_tokens, 11500, "total_tokens matches");
  assert.strictEqual(latestRecord.prompt_cache_hit_tokens, 1000, "prompt_cache_hit_tokens matches");
  assert.strictEqual(latestRecord.prompt_cache_miss_tokens, 9000, "prompt_cache_miss_tokens matches");

  const EPSILON = 1e-6;
  assert(Math.abs(Number(latestRecord.input_cache_hit_cost_usd) - expectedCost.inputCacheHitCost) < EPSILON, "input_cache_hit_cost_usd matches");
  assert(Math.abs(Number(latestRecord.input_cache_miss_cost_usd) - expectedCost.inputCacheMissCost) < EPSILON, "input_cache_miss_cost_usd matches");
  assert(Math.abs(Number(latestRecord.output_cost_usd) - expectedCost.outputCost) < EPSILON, "output_cost_usd matches");
  assert(Math.abs(Number(latestRecord.total_cost_usd) - expectedCost.totalCost) < EPSILON, "total_cost_usd matches");

  // Verify privacy: No text/prompt fields exist in record
  assert(!('prompt' in latestRecord), "No prompt text stored");
  assert(!('transcript' in latestRecord), "No transcript text stored");
  assert(!('content' in latestRecord), "No content text stored");

  console.log("✅ PASS: All Hasura AI Usage Integration & Privacy Assertions Passed!");

  // Clean up test record
  const cleanupMutation = `
    mutation CleanupTestUsage($userId: uuid!) {
      delete_Voice_Studio_ai_usage(where: { user_id: { _eq: $userId }, operation: { _eq: "test_content_audit" } }) {
        affected_rows
      }
    }
  `;
  await executeGraphQL({ query: cleanupMutation, variables: { userId: testUserId } });
  console.log("Cleaned up test record.");
}

runTest().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
