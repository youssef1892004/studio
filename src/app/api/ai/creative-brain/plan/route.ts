import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import {
  CreativeBrainError,
  CreativeBrainService,
  resolveCreativeBrainModel,
} from '@/server/ai/creative-brain/CreativeBrainService';
import {
  acquireOrJoinPlanRequest,
  computeCreativePlanFingerprint,
  deriveStablePlanIdempotencyKey,
  findCachedCompletedPlan,
  markPlanRequestCompleted,
  markPlanRequestFailed,
  waitForInFlightPlanRequest,
  type PlanRequestTelemetry,
} from '@/server/ai/creative-brain/creative-plan-idempotency';
import { CreativeBriefInput } from '@/lib/creative-brain/types';
import { calculateDeepSeekCost, recordAIUsage } from '@/server/ai/usage';

/**
 * POST /api/ai/creative-brain/plan
 *
 * Generates an original, schema-validated CreativeProductionPlan (v1.0.0)
 * using DeepSeek V4 Pro with persistent PostgreSQL idempotency, in-flight
 * coalescing across concurrent duplicate clicks/retries, and fingerprint Plan Cache.
 */
export async function POST(req: NextRequest) {
  let claimedIdempotencyKey: string | null = null;
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Authentication required.' },
        { status: 401 }
      );
    }

    const body = (await req.json()) as Partial<CreativeBriefInput> & {
      idempotencyKey?: string;
      forceRegenerate?: boolean;
      revisionNonce?: string | number;
    };
    const brief = (body.brief || '').trim();
    if (!brief || brief.length < 5) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_INPUT',
          error: 'A video brief of at least 5 characters is required.',
        },
        { status: 400 }
      );
    }

    const input: CreativeBriefInput = {
      brief,
      targetAudience: (body.targetAudience || '').trim() || 'Target audience implied by brief',
      videoPurpose: (body.videoPurpose || '').trim() || 'Brand & story communication',
      language: body.language || 'auto',
      durationSec: Math.max(5, Math.min(300, Number(body.durationSec) || 30)),
      platform: (body.platform || '').trim() || 'youtube',
      aspectRatio: body.aspectRatio || '16:9',
      brandIdentity: body.brandIdentity,
      visualPreferences: body.visualPreferences,
      availableAssets: Array.isArray(body.availableAssets) ? body.availableAssets : undefined,
      projectId: body.projectId,
    };

    const forceRegenerate = Boolean(body.forceRegenerate);
    const effectiveUserId = userId || '00000000-0000-0000-0000-000000000000';
    const fingerprint = computeCreativePlanFingerprint({
      userId: effectiveUserId,
      projectId: input.projectId || null,
      input,
    });
    const headerIdemKey = req.headers.get('x-idempotency-key') || req.headers.get('idempotency-key');
    const idempotencyKey = deriveStablePlanIdempotencyKey({
      fingerprint,
      clientIdempotencyKey: body.idempotencyKey || headerIdemKey,
      forceRegenerate,
      revisionNonce: body.revisionNonce,
    });

    // 1. Plan Cache: reuse valid completed plan when inputs are unchanged unless explicit regeneration
    if (userId && !forceRegenerate) {
      const cached = await findCachedCompletedPlan({
        userId,
        projectId: input.projectId || null,
        fingerprint,
      }).catch(() => null);

      if (cached?.plan) {
        return NextResponse.json({
          success: true,
          plan: cached.plan,
          validation: cached.validation || { valid: true, errors: [], warnings: [] },
          deduplicated: true,
          cacheHit: true,
          revisionNumber: cached.revisionNumber,
        });
      }
    }

    // 2. Atomic DB Idempotency & In-Flight Request Coalescing (works across multiple instances)
    if (userId) {
      const { record, isOwner } = await acquireOrJoinPlanRequest({
        idempotencyKey,
        requestFingerprint: fingerprint,
        userId,
        projectId: input.projectId || null,
        isExplicitRegeneration: forceRegenerate,
      });

      if (!isOwner) {
        if (record.status === 'completed' && record.plan) {
          return NextResponse.json({
            success: true,
            plan: record.plan,
            validation: record.validation || { valid: true, errors: [], warnings: [] },
            deduplicated: true,
            cacheHit: true,
            revisionNumber: record.revisionNumber,
          });
        }
        if (record.status === 'running') {
          const awaited = await waitForInFlightPlanRequest(record.idempotencyKey);
          if (awaited?.status === 'completed' && awaited.plan) {
            return NextResponse.json({
              success: true,
              plan: awaited.plan,
              validation: awaited.validation || { valid: true, errors: [], warnings: [] },
              deduplicated: true,
              cacheHit: false,
              revisionNumber: awaited.revisionNumber,
            });
          }
          if (awaited?.status === 'failed') {
            return NextResponse.json(
              {
                success: false,
                code: awaited.errorCode || 'PLAN_GENERATION_FAILED',
                error: awaited.errorMessage || 'Previous plan generation attempt failed.',
                deduplicated: true,
              },
              { status: 500 }
            );
          }
          return NextResponse.json(
            {
              success: false,
              code: 'IN_FLIGHT_TIMEOUT',
              error: 'An identical plan generation is still running. Please wait a moment.',
              deduplicated: true,
            },
            { status: 409 }
          );
        }
      }
      claimedIdempotencyKey = record.idempotencyKey;
    }

    const result = await CreativeBrainService.generateProductionPlan(input);
    const usagePayload = {
      prompt_tokens: result.telemetry?.promptTokens ?? result.plan.modelAttribution.promptTokens ?? 0,
      completion_tokens: result.telemetry?.completionTokens ?? result.plan.modelAttribution.completionTokens ?? 0,
      total_tokens: result.telemetry?.totalTokens ?? result.plan.modelAttribution.totalTokens ?? 0,
      prompt_cache_hit_tokens: result.telemetry?.promptCacheHitTokens ?? 0,
      prompt_cache_miss_tokens: result.telemetry?.promptCacheMissTokens ?? (result.plan.modelAttribution.promptTokens ?? 0),
    };
    const costBreakdown = calculateDeepSeekCost(usagePayload);
    const telemetry: PlanRequestTelemetry = {
      requestedModel: result.telemetry?.requestedModel || resolveCreativeBrainModel(),
      returnedModel: result.telemetry?.returnedModel || result.plan.modelAttribution.model,
      promptTokens: usagePayload.prompt_tokens,
      completionTokens: usagePayload.completion_tokens,
      reasoningTokens: result.telemetry?.reasoningTokens ?? result.plan.modelAttribution.reasoningTokens ?? 0,
      promptCacheHitTokens: usagePayload.prompt_cache_hit_tokens,
      promptCacheMissTokens: usagePayload.prompt_cache_miss_tokens,
      totalTokens: usagePayload.total_tokens,
      retryCount: result.telemetry?.retryCount ?? Math.max(0, result.attempts - 1),
      providerCalls: result.telemetry?.providerCalls ?? result.attempts,
      cacheHit: false,
      deduplicated: false,
      costUsd: costBreakdown.totalCost,
      latencyMs: result.telemetry?.latencyMs ?? result.plan.modelAttribution.latencyMs ?? 0,
    };

    if (claimedIdempotencyKey) {
      await markPlanRequestCompleted({
        idempotencyKey: claimedIdempotencyKey,
        plan: result.plan,
        validation: result.validation,
        telemetry,
      }).catch((err) => console.warn('[API /api/ai/creative-brain/plan] Failed to persist plan cache row:', err));
    }

    if (userId) {
      void recordAIUsage({
        userId,
        projectId: input.projectId || null,
        operation: 'creative_brain_plan',
        model: result.plan.modelAttribution.model,
        usage: usagePayload,
      });
    }

    return NextResponse.json({
      success: true,
      plan: result.plan,
      validation: result.validation,
      deduplicated: false,
      cacheHit: false,
    });
  } catch (error: any) {
    if (claimedIdempotencyKey) {
      await markPlanRequestFailed({
        idempotencyKey: claimedIdempotencyKey,
        errorCode: error instanceof CreativeBrainError ? error.code : 'INTERNAL_ERROR',
        errorMessage: error?.message || 'Failed to generate CreativeProductionPlan.',
      }).catch(() => {});
    }
    if (error instanceof CreativeBrainError) {
      const status =
        error.code === 'INVALID_INPUT'
          ? 400
          : error.code === 'PROVIDER_NOT_CONFIGURED'
            ? 503
            : error.code === 'MODEL_MISMATCH'
              ? 502
              : error.code === 'SCHEMA_VALIDATION_FAILED'
                ? 422
                : 500;
      return NextResponse.json(
        {
          success: false,
          code: error.code,
          error: error.message,
          details: error.details,
        },
        { status }
      );
    }

    console.error('[API /api/ai/creative-brain/plan] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to generate CreativeProductionPlan.',
      },
      { status: 500 }
    );
  }
}
