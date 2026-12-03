/**
 * Muejam Studio — Per-Job Cost Accounting & Cache Savings Telemetry
 *
 * Internal server-side cost accounting across LLM planning, vision inspection,
 * AI image generation, voiceover synthesis, SFX resolution, and music beds.
 * Kept strictly in server/job metadata (never expose internal provider/model
 * identifiers inside end-user Creation Chat copy).
 */

export interface JobCostAccounting {
  deepseek: {
    calls: number;
    retries: number;
    promptTokens: number;
    completionTokens: number;
    reasoningTokens: number;
    promptCacheHitTokens: number;
    promptCacheMissTokens: number;
    totalTokens: number;
    planCacheHit: boolean;
    costUsd: number;
  };
  vision: {
    calls: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costUsd: number;
  };
  imageGeneration: {
    generatedCount: number;
    cacheHits: number;
    regeneratedCount: number;
    costUsd: number;
    estimatedSavedUsd: number;
  };
  voiceover: {
    generatedCount: number;
    cacheHits: number;
    totalCharacters: number;
    costUsd: number;
    estimatedSavedUsd: number;
  };
  sfx: {
    resolvedCount: number;
    fetchedFreshCount: number;
    synthesizedFreshCount: number;
    cacheHits: number;
    costUsd: number;
  };
  music: {
    resolved: boolean;
    source: 'user_upload' | 'synthesized_ambient_score' | 'none';
    cacheHit: boolean;
    costUsd: number;
  };
  stockMedia: {
    boundCount: number;
    cacheHits: number;
    costUsd: number;
  };
  totals: {
    actualCostUsd: number;
    estimatedUncachedBaselineUsd: number;
    estimatedCacheSavingsUsd: number;
    cacheReusePercent: number;
  };
  pricingNotes: string[];
}

export const GEMMA_VISION_RATES_USD_PER_TOKEN = {
  INPUT: 0.1 / 1_000_000,
  OUTPUT: 0.3 / 1_000_000,
} as const;

export const DEFAULT_FLUX_16_9_ESTIMATED_COST_USD =
  Math.round(0.014 * (1344 / 1024) * (768 / 1024) * 100000) / 100000;

export function roundUsd(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function calculateVisionCostUsd(promptTokens: number, completionTokens: number): number {
  const inCost = Math.max(0, promptTokens) * GEMMA_VISION_RATES_USD_PER_TOKEN.INPUT;
  const outCost = Math.max(0, completionTokens) * GEMMA_VISION_RATES_USD_PER_TOKEN.OUTPUT;
  return roundUsd(inCost + outCost);
}

export function calculateVoiceoverCostUsd(characters: number): number {
  const ratePer1k = Number(process.env.ELEVENLABS_USD_PER_1K_CHARS || 0.22);
  const safeRate = Number.isFinite(ratePer1k) && ratePer1k >= 0 ? ratePer1k : 0.22;
  return roundUsd((Math.max(0, characters) / 1000) * safeRate);
}

export function createEmptyJobCostAccounting(): JobCostAccounting {
  return {
    deepseek: {
      calls: 0,
      retries: 0,
      promptTokens: 0,
      completionTokens: 0,
      reasoningTokens: 0,
      promptCacheHitTokens: 0,
      promptCacheMissTokens: 0,
      totalTokens: 0,
      planCacheHit: false,
      costUsd: 0,
    },
    vision: {
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      costUsd: 0,
    },
    imageGeneration: {
      generatedCount: 0,
      cacheHits: 0,
      regeneratedCount: 0,
      costUsd: 0,
      estimatedSavedUsd: 0,
    },
    voiceover: {
      generatedCount: 0,
      cacheHits: 0,
      totalCharacters: 0,
      costUsd: 0,
      estimatedSavedUsd: 0,
    },
    sfx: {
      resolvedCount: 0,
      fetchedFreshCount: 0,
      synthesizedFreshCount: 0,
      cacheHits: 0,
      costUsd: 0,
    },
    music: {
      resolved: false,
      source: 'none',
      cacheHit: false,
      costUsd: 0,
    },
    stockMedia: {
      boundCount: 0,
      cacheHits: 0,
      costUsd: 0,
    },
    totals: {
      actualCostUsd: 0,
      estimatedUncachedBaselineUsd: 0,
      estimatedCacheSavingsUsd: 0,
      cacheReusePercent: 0,
    },
    pricingNotes: [],
  };
}

export function finalizeJobCostAccounting(accounting: JobCostAccounting): JobCostAccounting {
  const actualCostUsd = roundUsd(
    accounting.deepseek.costUsd +
      accounting.vision.costUsd +
      accounting.imageGeneration.costUsd +
      accounting.voiceover.costUsd +
      accounting.sfx.costUsd +
      accounting.music.costUsd +
      accounting.stockMedia.costUsd
  );

  // Estimate what this exact run would cost if DeepSeek plan/prompt cache, S3 image cache,
  // and S3 voiceover cache were cold.
  const deepseekMissDeltaUsd = accounting.deepseek.planCacheHit
    ? roundUsd(
        accounting.deepseek.promptTokens * (0.435 / 1_000_000) +
          accounting.deepseek.completionTokens * (0.87 / 1_000_000)
      )
    : roundUsd(
        accounting.deepseek.promptCacheHitTokens *
          ((0.435 - 0.003625) / 1_000_000)
      );

  const estimatedCacheSavingsUsd = roundUsd(
    deepseekMissDeltaUsd +
      accounting.imageGeneration.estimatedSavedUsd +
      accounting.voiceover.estimatedSavedUsd
  );

  const estimatedUncachedBaselineUsd = roundUsd(actualCostUsd + estimatedCacheSavingsUsd);

  const cacheableUnitsTotal =
    accounting.imageGeneration.generatedCount +
    accounting.imageGeneration.cacheHits +
    accounting.voiceover.generatedCount +
    accounting.voiceover.cacheHits +
    accounting.sfx.resolvedCount +
    (accounting.music.resolved ? 1 : 0);

  const cacheHitUnits =
    accounting.imageGeneration.cacheHits +
    accounting.voiceover.cacheHits +
    accounting.sfx.cacheHits +
    (accounting.music.resolved && accounting.music.cacheHit ? 1 : 0);

  const cacheReusePercent =
    cacheableUnitsTotal > 0 ? Math.round((cacheHitUnits / cacheableUnitsTotal) * 100) : 0;

  const notes = new Set(accounting.pricingNotes || []);
  notes.add('DeepSeek billing uses actual prompt_cache_hit_tokens ($0.003625/1M), cache_miss ($0.435/1M), and output ($0.87/1M).');
  notes.add('Vision billing uses observed token counts @ $0.10/1M input and $0.30/1M output.');
  notes.add('Image billing uses $0.014 * (w/1024) * (h/1024) for fresh generations ($0 on S3 cache reuse).');
  notes.add(
    `Voiceover billing estimates $${Number(process.env.ELEVENLABS_USD_PER_1K_CHARS || 0.22).toFixed(2)}/1k synthesized characters ($0 on S3 cache reuse).`
  );

  return {
    ...accounting,
    deepseek: {
      ...accounting.deepseek,
      costUsd: roundUsd(accounting.deepseek.costUsd),
    },
    vision: {
      ...accounting.vision,
      costUsd: roundUsd(accounting.vision.costUsd),
    },
    imageGeneration: {
      ...accounting.imageGeneration,
      costUsd: roundUsd(accounting.imageGeneration.costUsd),
      estimatedSavedUsd: roundUsd(accounting.imageGeneration.estimatedSavedUsd),
    },
    voiceover: {
      ...accounting.voiceover,
      costUsd: roundUsd(accounting.voiceover.costUsd),
      estimatedSavedUsd: roundUsd(accounting.voiceover.estimatedSavedUsd),
    },
    totals: {
      actualCostUsd,
      estimatedUncachedBaselineUsd,
      estimatedCacheSavingsUsd,
      cacheReusePercent,
    },
    pricingNotes: Array.from(notes),
  };
}

export function mergeJobCostAccounting(
  base?: Partial<JobCostAccounting> | null,
  addition?: Partial<JobCostAccounting> | null
): JobCostAccounting {
  const empty = createEmptyJobCostAccounting();
  const a = base || empty;
  const b = addition || empty;

  const merged: JobCostAccounting = {
    deepseek: {
      calls: (a.deepseek?.calls || 0) + (b.deepseek?.calls || 0),
      retries: (a.deepseek?.retries || 0) + (b.deepseek?.retries || 0),
      promptTokens: (a.deepseek?.promptTokens || 0) + (b.deepseek?.promptTokens || 0),
      completionTokens: (a.deepseek?.completionTokens || 0) + (b.deepseek?.completionTokens || 0),
      reasoningTokens: (a.deepseek?.reasoningTokens || 0) + (b.deepseek?.reasoningTokens || 0),
      promptCacheHitTokens: (a.deepseek?.promptCacheHitTokens || 0) + (b.deepseek?.promptCacheHitTokens || 0),
      promptCacheMissTokens: (a.deepseek?.promptCacheMissTokens || 0) + (b.deepseek?.promptCacheMissTokens || 0),
      totalTokens: (a.deepseek?.totalTokens || 0) + (b.deepseek?.totalTokens || 0),
      planCacheHit: Boolean(a.deepseek?.planCacheHit || b.deepseek?.planCacheHit),
      costUsd: roundUsd((a.deepseek?.costUsd || 0) + (b.deepseek?.costUsd || 0)),
    },
    vision: {
      calls: (a.vision?.calls || 0) + (b.vision?.calls || 0),
      promptTokens: (a.vision?.promptTokens || 0) + (b.vision?.promptTokens || 0),
      completionTokens: (a.vision?.completionTokens || 0) + (b.vision?.completionTokens || 0),
      totalTokens: (a.vision?.totalTokens || 0) + (b.vision?.totalTokens || 0),
      costUsd: roundUsd((a.vision?.costUsd || 0) + (b.vision?.costUsd || 0)),
    },
    imageGeneration: {
      generatedCount: (a.imageGeneration?.generatedCount || 0) + (b.imageGeneration?.generatedCount || 0),
      cacheHits: (a.imageGeneration?.cacheHits || 0) + (b.imageGeneration?.cacheHits || 0),
      regeneratedCount: (a.imageGeneration?.regeneratedCount || 0) + (b.imageGeneration?.regeneratedCount || 0),
      costUsd: roundUsd((a.imageGeneration?.costUsd || 0) + (b.imageGeneration?.costUsd || 0)),
      estimatedSavedUsd: roundUsd((a.imageGeneration?.estimatedSavedUsd || 0) + (b.imageGeneration?.estimatedSavedUsd || 0)),
    },
    voiceover: {
      generatedCount: (a.voiceover?.generatedCount || 0) + (b.voiceover?.generatedCount || 0),
      cacheHits: (a.voiceover?.cacheHits || 0) + (b.voiceover?.cacheHits || 0),
      totalCharacters: (a.voiceover?.totalCharacters || 0) + (b.voiceover?.totalCharacters || 0),
      costUsd: roundUsd((a.voiceover?.costUsd || 0) + (b.voiceover?.costUsd || 0)),
      estimatedSavedUsd: roundUsd((a.voiceover?.estimatedSavedUsd || 0) + (b.voiceover?.estimatedSavedUsd || 0)),
    },
    sfx: {
      resolvedCount: (a.sfx?.resolvedCount || 0) + (b.sfx?.resolvedCount || 0),
      fetchedFreshCount: (a.sfx?.fetchedFreshCount || 0) + (b.sfx?.fetchedFreshCount || 0),
      synthesizedFreshCount: (a.sfx?.synthesizedFreshCount || 0) + (b.sfx?.synthesizedFreshCount || 0),
      cacheHits: (a.sfx?.cacheHits || 0) + (b.sfx?.cacheHits || 0),
      costUsd: roundUsd((a.sfx?.costUsd || 0) + (b.sfx?.costUsd || 0)),
    },
    music: {
      resolved: Boolean(b.music?.resolved || a.music?.resolved),
      source: b.music?.source && b.music.source !== 'none' ? b.music.source : a.music?.source || 'none',
      cacheHit: Boolean(b.music?.resolved ? b.music?.cacheHit : a.music?.cacheHit),
      costUsd: roundUsd((a.music?.costUsd || 0) + (b.music?.costUsd || 0)),
    },
    stockMedia: {
      boundCount: (a.stockMedia?.boundCount || 0) + (b.stockMedia?.boundCount || 0),
      cacheHits: (a.stockMedia?.cacheHits || 0) + (b.stockMedia?.cacheHits || 0),
      costUsd: roundUsd((a.stockMedia?.costUsd || 0) + (b.stockMedia?.costUsd || 0)),
    },
    totals: empty.totals,
    pricingNotes: [...(a.pricingNotes || []), ...(b.pricingNotes || [])],
  };

  return finalizeJobCostAccounting(merged);
}
