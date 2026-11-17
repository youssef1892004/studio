import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { CreativeBrainService } from '@/server/ai/creative-brain/CreativeBrainService';
import { CreativeProductionPlan } from '@/lib/creative-brain/types';
import { validateCreativeProductionPlan } from '@/lib/creative-brain/validator';
import { CompileSceneOptions, ResolvedExternalAsset } from '@/lib/creative-brain/compiler/types';

/**
 * POST /api/ai/creative-brain/compile
 *
 * Compiles an already generated DeepSeek V4 Pro CreativeProductionPlan (v1.0.0)
 * into editable MotionGraphicsDocument scenes + stitched master document +
 * Asset Intelligence bindings + synchronized Audio Manifest.
 * Executes zero additional LLM calls.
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
      resolvedAssets?: Record<string, ResolvedExternalAsset>;
      fpsOverride?: number;
    };

    if (!body?.plan || !Array.isArray(body.plan.scenes)) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_PLAN',
          error: 'A valid CreativeProductionPlan object is required.',
        },
        { status: 400 }
      );
    }

    const planValidation = validateCreativeProductionPlan(body.plan);
    if (!planValidation.valid) {
      return NextResponse.json(
        {
          success: false,
          code: 'PLAN_VALIDATION_FAILED',
          error: 'CreativeProductionPlan failed schema validation.',
          validationErrors: planValidation.errors,
        },
        { status: 422 }
      );
    }

    const compileOptions: CompileSceneOptions = {
      resolvedAssets: body.resolvedAssets,
      fpsOverride: body.fpsOverride,
    };

    const compiledProject = CreativeBrainService.compileProductionPlan(body.plan, compileOptions);

    return NextResponse.json({
      success: true,
      compiledProject,
      validation: planValidation,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        code: 'COMPILE_FAILED',
        error: err?.message || 'Scene compilation failed unexpectedly.',
      },
      { status: 500 }
    );
  }
}
