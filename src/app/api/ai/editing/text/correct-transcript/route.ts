import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { TextEditingService } from '@/server/ai/editing/text/TextEditingService';
import { CorrectTranscriptSegmentRequest } from '@/server/ai/editing/text/text-editing.types';

export const runtime = 'nodejs';
export const maxDuration = 120;

/**
 * POST /api/ai/editing/text/correct-transcript
 * Corrects speech recognition (STT) errors, misheard words, and typos in transcript segments
 * while strictly preserving the speaker's true words.
 */
export async function POST(req: NextRequest) {
  try {
    const body: CorrectTranscriptSegmentRequest = await req.json();
    const { projectId, segments, contextTopic, language } = body || {};

    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId.' },
        { status: 400 }
      );
    }

    if (!Array.isArray(segments) || segments.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Missing or empty segments array.' },
        { status: 400 }
      );
    }

    // 1. Verify Project Ownership
    const auth = await verifyProjectOwnership(req, projectId);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    // 2. Execute Transcript Correction via Service
    const service = new TextEditingService();
    const result = await service.correctTranscriptSegments({
      projectId,
      segments,
      contextTopic,
      language: language || 'ar',
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    console.error('[API /api/ai/editing/text/correct-transcript] Error:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to correct transcript.' },
      { status: 500 }
    );
  }
}
