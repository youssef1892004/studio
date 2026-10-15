import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { CaptionDesignService } from '@/server/ai/editing/captions/CaptionDesignService';
import { GenerateCaptionDesignPlanRequest } from '@/server/ai/editing/captions/caption-design.types';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/ai/captions/design-plan
 * Analyzes video caption sequence and produces a cohesive, context-aware visual design plan.
 * TEXT CONTENT IS STRICTLY PRESERVED UNCHANGED.
 */
export async function POST(req: NextRequest) {
  try {
    const body: GenerateCaptionDesignPlanRequest = await req.json();
    const { projectId, captions, preset } = body || {};

    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId.' },
        { status: 400 }
      );
    }

    if (!captions || !Array.isArray(captions) || captions.length === 0) {
      return NextResponse.json(
        { success: false, error: 'At least one caption is required to generate a design plan.' },
        { status: 400 }
      );
    }

    // 1. Verify Authentication & Project Ownership
    const auth = await verifyProjectOwnership(req, projectId);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    // 2. Generate Design Plan via Service
    const service = new CaptionDesignService();
    const plan = await service.generateDesignPlan(body);

    return NextResponse.json({
      success: true,
      plan,
    });
  } catch (err: any) {
    console.error('[captions/design-plan] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to generate caption design plan',
      },
      { status: 500 }
    );
  }
}
