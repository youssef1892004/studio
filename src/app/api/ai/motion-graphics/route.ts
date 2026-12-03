import { NextRequest, NextResponse } from 'next/server';
import { MotionGeneratorService } from '@/server/ai/motion-graphics/motion-generator.service';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    const body = await req.json();
    const {
      projectId,
      prompt,
      duration,
      aspectRatio,
      templateId,
      primaryColor,
      accentColor,
      brandName,
      isCodeAuthored,
      language,
      referenceStyle,
      assets,
    } = body || {};

    // 1. Authenticate caller & verify optional project ownership in ALL environments
    const auth = await authenticateAndAuthorizeSyncAiRequest(req, {
      projectId,
    });
    if (!auth.ok) {
      return auth.response;
    }

    const willAttemptLlm = Boolean(
      isCodeAuthored ||
        !templateId ||
        (typeof prompt === 'string' && prompt.trim().length > 0)
    );
    const requiredCredits = calculateOperationCredits('motion_graphics');

    // 2. Reserve credits BEFORE invoking AI Motion Scene Authoring
    if (willAttemptLlm) {
      const guardRes = await acquireSynchronousCreditGuard({
        userId: auth.userId,
        operation: 'motion_graphics',
        requiredCredits,
        referenceId: auth.projectId || null,
      });
      if (!guardRes.ok) {
        return guardRes.response;
      }
      creditGuard = guardRes.guard;
    }

    const generator = new MotionGeneratorService();
    const result = await generator.generateScene({
      prompt: prompt || '',
      duration: duration ? Number(duration) : undefined,
      aspectRatio,
      templateId,
      primaryColor,
      accentColor,
      brandName,
      isCodeAuthored,
      language,
      referenceStyle,
      assets,
    });

    // 3. Settle ONLY if paid DeepSeek provider actually authored the scene;
    // release reservation if deterministic fallback or static template was returned.
    if (creditGuard) {
      const usedPaidLlm = result.providerUsed === 'deepseek-chat';
      await creditGuard.settleVerifiedOnce(
        usedPaidLlm ? requiredCredits : 0,
        usedPaidLlm
          ? {
              billingBasis: 'fixed_operation_credits',
              providerUsed: result.providerUsed,
              elementCount: result.elementCount ?? 0,
              tokenTelemetryAvailable: false,
            }
          : null,
        'deterministic_motion_fallback_zero_llm_cost'
      );
    }

    return NextResponse.json({
      success: true,
      document: result.document,
      artDirection: result.artDirection,
      html: result.html,
      css: result.css,
      js: result.js,
      compiledHtml: result.compiledHtml,
      designConcept: result.designConcept,
      capabilitiesUsed: result.capabilitiesUsed,
      elementCount: result.elementCount,
      providerUsed: result.providerUsed,
      providerNote: result.providerNote,
    });
  } catch (error: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'motion_graphics_failed'
      );
    }
    console.error('[API Motion Graphics] AI Generation failed:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to generate motion graphics scene',
      },
      { status: 500 }
    );
  }
}
