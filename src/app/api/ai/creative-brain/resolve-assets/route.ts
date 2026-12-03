import { NextRequest, NextResponse } from 'next/server';
import { CreativeProductionPlan } from '@/lib/creative-brain/types';
import { validateCreativeProductionPlan } from '@/lib/creative-brain/validator';
import {
  AssetIntelligenceProgressEvent,
  CreativeAssetIntelligenceService,
  ResolveCreativeAssetsOptions,
} from '@/server/ai/creative-brain/CreativeAssetIntelligenceService';
import type { ResolvedExternalAsset } from '@/lib/creative-brain/compiler/types';
import {
  calculateOperationCredits,
  calculateVoiceGenerationCredits,
  normalizeTextForCreditCalculation,
} from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

export const runtime = 'nodejs';
export const maxDuration = 120;

/**
 * POST /api/ai/creative-brain/resolve-assets
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  let latestCheckpoint: AssetIntelligenceProgressEvent['checkpoint'] | null = null;

  try {
    const body = (await req.json()) as {
      plan?: CreativeProductionPlan;
      sceneNumbers?: number[];
      projectId?: string;
      includeStockMedia?: boolean;
      includeSfx?: boolean;
      generateVoiceover?: boolean;
      adjustDurationToVoiceover?: boolean;
      voiceId?: string;
      existingResolvedAssets?: Record<string, ResolvedExternalAsset>;
    };

    if (!body?.plan || !Array.isArray(body.plan.scenes)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_PLAN', error: 'A valid CreativeProductionPlan is required.' },
        { status: 400 }
      );
    }

    const auth = await authenticateAndAuthorizeSyncAiRequest(req, {
      projectId: body.projectId,
    });
    if (!auth.ok) {
      return auth.response;
    }

    const validation = validateCreativeProductionPlan(body.plan);
    if (!validation.valid) {
      return NextResponse.json(
        {
          success: false,
          code: 'PLAN_VALIDATION_FAILED',
          error: 'CreativeProductionPlan failed schema validation.',
          validationErrors: validation.errors,
        },
        { status: 422 }
      );
    }

    const targetSceneSet =
      Array.isArray(body.sceneNumbers) && body.sceneNumbers.length > 0
        ? new Set(body.sceneNumbers)
        : null;
    const generateVoiceover = body.generateVoiceover !== false;
    const baseOpCredits = calculateOperationCredits('video_production');
    let estimatedVoCredits = 0;

    if (generateVoiceover) {
      for (const sc of body.plan.scenes) {
        if (targetSceneSet && !targetSceneSet.has(sc.sceneNumber)) continue;
        const nar = sc.audioInstructions?.narration;
        if (nar?.hasVoiceover && nar?.spokenScript) {
          const norm = normalizeTextForCreditCalculation(nar.spokenScript);
          if (norm) {
            estimatedVoCredits += calculateVoiceGenerationCredits(norm);
          }
        }
      }
    }

    const requiredCredits = Math.max(1, baseOpCredits + estimatedVoCredits);
    const guardRes = await acquireSynchronousCreditGuard({
      userId: auth.userId,
      operation: 'video_production',
      requiredCredits,
      referenceId: auth.projectId || null,
    });
    if (!guardRes.ok) {
      return guardRes.response;
    }
    creditGuard = guardRes.guard;

    const options: ResolveCreativeAssetsOptions = {
      sceneNumbers: Array.isArray(body.sceneNumbers) ? body.sceneNumbers : undefined,
      projectId: auth.projectId || body.projectId,
      includeStockMedia: body.includeStockMedia !== false,
      includeSfx: body.includeSfx !== false,
      generateVoiceover,
      adjustDurationToVoiceover: body.adjustDurationToVoiceover !== false,
      voiceId: body.voiceId,
      existingResolvedAssets:
        body.existingResolvedAssets && typeof body.existingResolvedAssets === 'object'
          ? body.existingResolvedAssets
          : undefined,
      signal: req.signal,
      onProgress: (ev) => {
        if (ev.checkpoint) {
          latestCheckpoint = ev.checkpoint;
        }
      },
    };

    const result = await CreativeAssetIntelligenceService.resolveAndCompilePlan(
      body.plan,
      options
    );

    const report = result.resolutionReport;
    const freshVos = (report.voiceoverResolutions || []).filter(
      (v) => v.status === 'resolved' && !v.reusedFromS3
    );
    const freshVoCredits = freshVos.reduce(
      (sum, v) => sum + calculateVoiceGenerationCredits(v.spokenScript || ''),
      0
    );
    const freshImagesCount = (report.visualDecisions || []).filter(
      (d) => d.decision === 'generated_image_to_s3' && !d.reusedFromS3
    ).length;
    const visionCalls = Number(report.costAccounting?.vision?.calls ?? 0);
    const regenImages = Number(report.costAccounting?.imageGeneration?.regeneratedCount ?? 0);
    const verifiedAiOpCredits =
      freshImagesCount > 0 || visionCalls > 0 || regenImages > 0 ? baseOpCredits : 0;
    const totalVerifiedCredits = verifiedAiOpCredits + freshVoCredits;

    await creditGuard.settleVerifiedOnce(
      totalVerifiedCredits,
      {
        billingBasis: 'hybrid_operation_plus_voiceover_credits',
        freshVoiceoverCount: freshVos.length,
        freshVoiceoverCredits: freshVoCredits,
        freshGeneratedImagesCount: freshImagesCount + regenImages,
        visionCallsCount: visionCalls,
        observedCostUsd: report.costAccounting?.totals?.actualCostUsd ?? 0,
      },
      'all_assets_reused_from_s3_cache'
    );

    return NextResponse.json({
      success: true,
      compiledProject: result.compiledProject,
      resolutionReport: result.resolutionReport,
    });
  } catch (err: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      // Closure-assigned variable: TS control flow narrows it to `never`; re-widen explicitly.
      const checkpoint = latestCheckpoint as any;
      const partialVos = ((checkpoint?.voiceoverResolutions || []) as any[]).filter(
        (v: any) => v.status === 'resolved' && !v.reusedFromS3
      );
      const partialVoCredits = partialVos.reduce(
        (sum: number, v: any) => sum + calculateVoiceGenerationCredits(v.spokenScript || ''),
        0
      );
      const partialImages = ((checkpoint?.visualDecisions || []) as any[]).filter(
        (d: any) => d.decision === 'generated_image_to_s3' && !d.reusedFromS3
      ).length;
      const partialOpCredits =
        partialImages > 0 ? calculateOperationCredits('video_production') : 0;
      await creditGuard.settleVerifiedOnce(
        partialOpCredits + partialVoCredits,
        {
          billingBasis: 'hybrid_operation_plus_voiceover_credits',
          partialFailure: true,
          partialVoiceoversCount: partialVos.length,
          partialGeneratedImagesCount: partialImages,
        },
        req.signal?.aborted ? 'request_cancelled' : 'asset_resolution_failed'
      );
    }
    console.error('[/api/ai/creative-brain/resolve-assets] Error:', err);
    return NextResponse.json(
      {
        success: false,
        code: 'ASSET_RESOLUTION_FAILED',
        error: err?.message || 'Creative asset intelligence resolution failed.',
      },
      { status: 500 }
    );
  }
}
