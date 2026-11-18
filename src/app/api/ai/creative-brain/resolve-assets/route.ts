import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { CreativeProductionPlan } from '@/lib/creative-brain/types';
import { validateCreativeProductionPlan } from '@/lib/creative-brain/validator';
import {
  CreativeAssetIntelligenceService,
  ResolveCreativeAssetsOptions,
} from '@/server/ai/creative-brain/CreativeAssetIntelligenceService';
import type { ResolvedExternalAsset } from '@/lib/creative-brain/compiler/types';

export const runtime = 'nodejs';
export const maxDuration = 120;

/**
 * POST /api/ai/creative-brain/resolve-assets
 *
 * Phase 3 Endpoint: Executes AI-driven real asset intelligence across existing
 * Pixabay (video/image) + AssetRankingEngine + SFXMint + ElevenLabs + Wasabi S3,
 * keeping programmatic SVG strictly in telemetry/UI/diagram roles.
 * Performs zero LLM calls.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Authentication required.' },
        { status: 401 }
      );
    }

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

    const options: ResolveCreativeAssetsOptions = {
      sceneNumbers: Array.isArray(body.sceneNumbers) ? body.sceneNumbers : undefined,
      projectId: body.projectId,
      includeStockMedia: body.includeStockMedia !== false,
      includeSfx: body.includeSfx !== false,
      generateVoiceover: body.generateVoiceover !== false,
      adjustDurationToVoiceover: body.adjustDurationToVoiceover !== false,
      voiceId: body.voiceId,
      existingResolvedAssets:
        body.existingResolvedAssets && typeof body.existingResolvedAssets === 'object'
          ? body.existingResolvedAssets
          : undefined,
    };

    const result = await CreativeAssetIntelligenceService.resolveAndCompilePlan(
      body.plan,
      options
    );

    return NextResponse.json({
      success: true,
      compiledProject: result.compiledProject,
      resolutionReport: result.resolutionReport,
    });
  } catch (err: any) {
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
