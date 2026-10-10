import { executeGraphQL } from '@/lib/graphql';

export interface DeepSeekUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
  prompt_tokens_details?: {
    cached_tokens?: number;
  };
}

export interface CalculatedCost {
  inputCacheHitCost: number;
  inputCacheMissCost: number;
  outputCost: number;
  totalCost: number;
}

export interface RecordAIUsageParams {
  userId: string;
  projectId?: string | null;
  operation: 'content_audit' | 'analyze_transcript' | 'rewrite_script' | 'chat' | string;
  model: string;
  usage?: DeepSeekUsage | null;
}

// DeepSeek V4 Pro Pricing Rates (USD per 1,000,000 tokens)
export const DEEPSEEK_RATES = {
  CACHE_HIT_INPUT: 0.003625 / 1_000_000,
  CACHE_MISS_INPUT: 0.435 / 1_000_000,
  OUTPUT: 0.87 / 1_000_000,
};

/**
 * Calculates itemized DeepSeek V4 Pro API costs based on token cache hit/miss and completion usage.
 */
export function calculateDeepSeekCost(usage?: DeepSeekUsage | null): CalculatedCost {
  if (!usage) {
    return {
      inputCacheHitCost: 0,
      inputCacheMissCost: 0,
      outputCost: 0,
      totalCost: 0,
    };
  }

  const promptTokens = usage.prompt_tokens ?? 0;
  const completionTokens = usage.completion_tokens ?? 0;

  // Extract cache hit tokens from OpenAI/DeepSeek usage structure
  let cacheHitTokens = usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? 0;
  if (cacheHitTokens > promptTokens) {
    cacheHitTokens = promptTokens;
  }

  // Calculate cache miss tokens
  let cacheMissTokens = usage.prompt_cache_miss_tokens ?? Math.max(0, promptTokens - cacheHitTokens);

  const inputCacheHitCost = cacheHitTokens * DEEPSEEK_RATES.CACHE_HIT_INPUT;
  const inputCacheMissCost = cacheMissTokens * DEEPSEEK_RATES.CACHE_MISS_INPUT;
  const outputCost = completionTokens * DEEPSEEK_RATES.OUTPUT;
  const totalCost = inputCacheHitCost + inputCacheMissCost + outputCost;

  return {
    inputCacheHitCost,
    inputCacheMissCost,
    outputCost,
    totalCost,
  };
}

const INSERT_AI_USAGE_MUTATION = `
  mutation InsertAIUsage(
    $user_id: uuid!,
    $project_id: uuid,
    $operation: String!,
    $model: String!,
    $prompt_tokens: Int!,
    $completion_tokens: Int!,
    $total_tokens: Int!,
    $prompt_cache_hit_tokens: Int!,
    $prompt_cache_miss_tokens: Int!,
    $input_cache_hit_cost_usd: numeric!,
    $input_cache_miss_cost_usd: numeric!,
    $output_cost_usd: numeric!,
    $total_cost_usd: numeric!
  ) {
    insert_Voice_Studio_ai_usage_one(object: {
      user_id: $user_id,
      project_id: $project_id,
      operation: $operation,
      model: $model,
      prompt_tokens: $prompt_tokens,
      completion_tokens: $completion_tokens,
      total_tokens: $total_tokens,
      prompt_cache_hit_tokens: $prompt_cache_hit_tokens,
      prompt_cache_miss_tokens: $prompt_cache_miss_tokens,
      input_cache_hit_cost_usd: $input_cache_hit_cost_usd,
      input_cache_miss_cost_usd: $input_cache_miss_cost_usd,
      output_cost_usd: $output_cost_usd,
      total_cost_usd: $total_cost_usd
    }) {
      id
      created_at
    }
  }
`;

/**
 * Non-blocking helper to log AI Usage metadata into Hasura.
 * NEVER throws or blocks client AI response if Hasura insert fails.
 */
export async function recordAIUsage({
  userId,
  projectId,
  operation,
  model,
  usage,
}: RecordAIUsageParams): Promise<void> {
  if (!userId) {
    console.warn(`[AI Usage] Warning: Skipped recording usage for operation '${operation}' (missing userId)`);
    return;
  }

  try {
    const cost = calculateDeepSeekCost(usage);

    const promptTokens = usage?.prompt_tokens ?? 0;
    const completionTokens = usage?.completion_tokens ?? 0;
    const totalTokens = usage?.total_tokens ?? (promptTokens + completionTokens);

    let cacheHitTokens = usage?.prompt_cache_hit_tokens ?? usage?.prompt_tokens_details?.cached_tokens ?? 0;
    if (cacheHitTokens > promptTokens) cacheHitTokens = promptTokens;
    let cacheMissTokens = usage?.prompt_cache_miss_tokens ?? Math.max(0, promptTokens - cacheHitTokens);

    // Execute GraphQL insertion
    const result = await executeGraphQL({
      query: INSERT_AI_USAGE_MUTATION,
      variables: {
        user_id: userId,
        project_id: projectId || null,
        operation,
        model,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: totalTokens,
        prompt_cache_hit_tokens: cacheHitTokens,
        prompt_cache_miss_tokens: cacheMissTokens,
        input_cache_hit_cost_usd: cost.inputCacheHitCost,
        input_cache_miss_cost_usd: cost.inputCacheMissCost,
        output_cost_usd: cost.outputCost,
        total_cost_usd: cost.totalCost,
      },
    });

    if (result.errors) {
      console.error(`[AI Usage Error] Failed to log usage for user ${userId}:`, result.errors);
    } else {
      console.log(`[AI Usage Recorded] op=${operation} user=${userId} cost=$${cost.totalCost.toFixed(8)}`);
    }
  } catch (error) {
    console.error(`[AI Usage Exception] Failed to record AI usage safely:`, error);
    // Silent fail - non-blocking for AI response
  }
}
