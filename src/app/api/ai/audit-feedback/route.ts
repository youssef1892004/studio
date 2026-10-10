import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { ProjectMemoryService } from '@/server/ai/memory/ProjectMemoryService';
import { FeedbackEvent } from '@/server/ai/director-types';

export async function POST(req: NextRequest) {
  const userId = getUserId(req);

  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { projectId, decisionId, action, originalRecommendation, modifiedRecommendation, existingMemories = [] } = body;

    if (!projectId || !action) {
      return NextResponse.json({ error: 'Missing projectId or action' }, { status: 400 });
    }

    if (!['apply', 'ignore', 'reject', 'edit'].includes(action)) {
      return NextResponse.json({ error: 'Invalid feedback action' }, { status: 400 });
    }

    const feedbackEvent: FeedbackEvent = {
      projectId,
      decisionId: decisionId || 'dec_general',
      action,
      originalRecommendation,
      modifiedRecommendation,
      timestamp: new Date().toISOString()
    };

    const updatedMemories = ProjectMemoryService.recordFeedback(existingMemories, feedbackEvent);

    return NextResponse.json({
      success: true,
      actionRecorded: action,
      activeMemories: updatedMemories,
      activeMemoriesCount: updatedMemories.length
    });
  } catch (error: any) {
    console.error('Audit Feedback Error:', error);
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}
