import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { TimelineExecutionService } from '@/server/ai/execution/TimelineExecutionService';
import { EditorialActionSnapshot } from '@/server/ai/director-types';

export const runtime = 'nodejs';

/**
 * POST /api/ai/editing/undo-suggestion
 * Rolls back a previously applied AI suggestion using its snapshot (Phase 3 Undo/Rollback).
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { project, snapshot } = body;

    if (!project || !snapshot) {
      return NextResponse.json(
        { success: false, error: 'Missing required project or snapshot' },
        { status: 400 }
      );
    }

    const restoredProject = TimelineExecutionService.rollbackSnapshot(
      project,
      snapshot as EditorialActionSnapshot
    );

    return NextResponse.json({
      success: true,
      updatedProject: restoredProject,
    });
  } catch (err: any) {
    console.error('[/api/ai/editing/undo-suggestion] Error rolling back snapshot:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to roll back suggestion' },
      { status: 500 }
    );
  }
}
