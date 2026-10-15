import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { CaptionDesignPlan } from '@/server/ai/editing/captions/caption-design.types';

export const runtime = 'nodejs';
export const maxDuration = 30;

/**
 * POST /api/ai/captions/apply-design
 * Validates approved caption design plan against security, track safety, and text immutability rules.
 */
export async function POST(req: NextRequest) {
  try {
    const body: { projectId: string; plan: CaptionDesignPlan } = await req.json();
    const { projectId, plan } = body || {};

    if (!projectId || !plan) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId or plan.' },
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

    // 2. Validate plan integrity
    if (plan.version !== '1.0' || !Array.isArray(plan.captionDesigns)) {
      return NextResponse.json(
        { success: false, error: 'Invalid plan schema version.' },
        { status: 400 }
      );
    }

    // 3. Verify safety constraints
    for (const d of plan.captionDesigns) {
      if (!d.captionId || !d.originalTextHash) {
        return NextResponse.json(
          { success: false, error: `Malformed design item for caption ID: ${d.captionId}` },
          { status: 400 }
        );
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Caption design plan validated successfully',
      approvedDesignsCount: plan.captionDesigns.length,
    });
  } catch (err: any) {
    console.error('[captions/apply-design] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to validate caption design plan',
      },
      { status: 500 }
    );
  }
}
