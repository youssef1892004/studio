import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { verifyProjectOwnership } from '@/lib/project-auth';
import {
  createGenerationJob,
  listGenerationJobsByProject,
  AIGenerationJobConfig,
} from '@/lib/director/ai-generation-jobs-db';
import { AIGenerationWorker } from '@/server/ai/director/AIGenerationWorker';

/**
 * POST /api/ai/director/jobs
 * Creates a persistent AI Director generation job and dispatches it to the background worker.
 * Returns immediately (< 150ms) so the UI remains completely responsive and decoupled.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ success: false, error: 'Unauthorized: Authentication required.' }, { status: 401 });
    }

    const body = await req.json();
    const prompt = (body.prompt || '').trim();
    const projectId = body.projectId;

    if (!prompt) {
      return NextResponse.json({ success: false, error: 'Prompt or script cannot be empty.' }, { status: 400 });
    }

    if (!projectId) {
      return NextResponse.json({ success: false, error: 'Missing projectId.' }, { status: 400 });
    }

    // Verify project ownership
    const ownership = await verifyProjectOwnership(req, projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ success: false, error: ownership.error }, { status: ownership.status });
    }

    // Check LLM API key
    const apiKey = process.env.DEEPSEEK_API_KEY || '';
    if (!apiKey || apiKey === 'dummy' || !apiKey.startsWith('sk-')) {
      return NextResponse.json(
        {
          success: false,
          error: 'DEEPSEEK_API_KEY is not configured on the server.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    const configuration: AIGenerationJobConfig = {
      targetDuration: body.targetDuration ? Number(body.targetDuration) : 30,
      aspectRatio: body.aspectRatio || '16:9',
      stylePreset: body.stylePreset || 'cinematic',
      language: body.language || 'auto',
      voiceId: body.voiceId,
      voiceName: body.voiceName,
      generateNarrationAudio: body.generateNarrationAudio !== false,
      includeStockMedia: body.includeStockMedia !== false,
      brandAssets: body.brandAssets,
      generateVisualFallbacks: body.generateVisualFallbacks !== false,
      backgroundMusicUrl: body.backgroundMusicUrl,
      backgroundMusicName: body.backgroundMusicName,
      referenceStyleProfile: body.referenceStyleProfile,
      referenceStyleStrength: body.referenceStyleStrength,
      enableReferenceStyling: body.enableReferenceStyling,
      autoBuildTimeline: Boolean(body.autoBuildTimeline),
    };

    const job = await createGenerationJob({
      projectId,
      userId: userId || 'anonymous-user',
      prompt,
      configuration,
    });

    // Start background processing without awaiting completion
    AIGenerationWorker.enqueue(job);
    AIGenerationWorker.processJob(job.id).catch((err) => {
      console.error(`[BackgroundJobExecution] Unhandled error in job ${job.id}:`, err);
    });

    return NextResponse.json(
      {
        success: true,
        job,
      },
      { status: 202 }
    );
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs] Error creating job:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to create generation job.',
      },
      { status: 500 }
    );
  }
}

/**
 * GET /api/ai/director/jobs?projectId=...
 * Lists all generation jobs for a given project.
 */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const projectId = url.searchParams.get('projectId');

    if (!projectId) {
      return NextResponse.json({ success: false, error: 'Missing projectId.' }, { status: 400 });
    }

    // Verify project ownership
    const ownership = await verifyProjectOwnership(req, projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ success: false, error: ownership.error }, { status: ownership.status });
    }

    const jobs = await listGenerationJobsByProject(projectId);
    return NextResponse.json({
      success: true,
      jobs,
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs] Error listing jobs:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to retrieve generation jobs.',
      },
      { status: 500 }
    );
  }
}

