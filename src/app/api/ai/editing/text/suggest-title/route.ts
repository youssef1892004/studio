import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { TextEditingService } from '@/server/ai/editing/text/TextEditingService';
import { GenerateSceneTitleRequest } from '@/server/ai/editing/text/text-editing.types';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/ai/editing/text/suggest-title
 * Generates alternative titles and on-screen text overlays from scene context.
 */
export async function POST(req: NextRequest) {
  try {
    const body: GenerateSceneTitleRequest = await req.json();
    const { projectId } = body || {};

    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId.' },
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

    // 2. Generate Titles via Service
    const service = new TextEditingService();
    const suggestions = await service.generateSceneTitles(body);

    return NextResponse.json({
      success: true,
      suggestions,
    });
  } catch (err: any) {
    console.error('[text/suggest-title] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to generate scene title suggestions',
      },
      { status: 500 }
    );
  }
}
