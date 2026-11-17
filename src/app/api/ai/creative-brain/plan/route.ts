import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import {
  CreativeBrainError,
  CreativeBrainService,
} from '@/server/ai/creative-brain/CreativeBrainService';
import { CreativeBriefInput } from '@/lib/creative-brain/types';
import { recordAIUsage } from '@/server/ai/usage';

/**
 * POST /api/ai/creative-brain/plan
 *
 * Generates an original, schema-validated CreativeProductionPlan (v1.0.0)
 * using the connected AI provider (DeepSeek via LLMProviderFactory).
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

    const body = (await req.json()) as Partial<CreativeBriefInput>;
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

    const result = await CreativeBrainService.generateProductionPlan(input);

    if (userId) {
      void recordAIUsage({
        userId,
        projectId: input.projectId || null,
        operation: 'creative_brain_plan',
        model: result.plan.modelAttribution.model,
        usage: {
          prompt_tokens: result.plan.modelAttribution.promptTokens,
          completion_tokens: result.plan.modelAttribution.completionTokens,
          total_tokens: result.plan.modelAttribution.totalTokens,
        },
      });
    }

    return NextResponse.json({
      success: true,
      plan: result.plan,
      validation: result.validation,
    });
  } catch (error: any) {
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
