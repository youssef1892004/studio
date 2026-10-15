import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { TextEditingService } from '@/server/ai/editing/text/TextEditingService';
import { TextEditRequest } from '@/server/ai/editing/text/text-editing.types';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/ai/editing/text/suggest
 * Generates structured AI text editing suggestions for captions, subtitles, and titles.
 */
export async function POST(req: NextRequest) {
  try {
    const body: TextEditRequest = await req.json();
    const { projectId, originalText, operation } = body || {};

    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId.' },
        { status: 400 }
      );
    }

    if (!originalText || typeof originalText !== 'string' || !originalText.trim()) {
      return NextResponse.json(
        { success: false, error: 'Missing or empty originalText.' },
        { status: 400 }
      );
    }

    const validOperations = [
      'proofread',
      'rewrite',
      'shorten',
      'title',
      'alternative_titles',
      'tone',
      'simplify',
      'translate',
    ];

    if (!operation || !validOperations.includes(operation)) {
      return NextResponse.json(
        { success: false, error: `Invalid operation. Supported: ${validOperations.join(', ')}` },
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

    // 2. Execute AI Text Editing via Service
    const service = new TextEditingService();
    const result = await service.editExistingText(body);

    return NextResponse.json({
      success: true,
      result,
    });
  } catch (err: any) {
    console.error('[text/suggest] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to generate text edit suggestions',
      },
      { status: 500 }
    );
  }
}
