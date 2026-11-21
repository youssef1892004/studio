import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import {
  buildInitialJobSteps,
} from '@/lib/creation-chat/job-steps';
import {
  createOrGetIdempotentCreationJob,
  listCreationJobsForProject,
  mergeProjectAiMetadataAtomic,
  readProjectBlocksRawSql,
} from '@/server/creation-chat/creation-jobs-db';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';
import { resolveCreativeBrainModel } from '@/server/ai/creative-brain/CreativeBrainService';
import type {
  CreationAIEngine,
  CreationChatAttachment,
  CreationChatMessage,
  CreationChatState,
  CreationProductionJobType,
} from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const projectId = req.nextUrl.searchParams.get('projectId') || '';
    const ownership = await verifyProjectOwnership(req, projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ error: ownership.error }, { status: ownership.status });
    }

    CreationJobRunner.ensureStarted();
    const jobs = await listCreationJobsForProject(projectId);
    return NextResponse.json({ jobs });
  } catch (err: any) {
    console.error('[API /creation-chat/jobs GET] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to load background creation jobs' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const projectId = String(body?.projectId || '').trim();
    const jobType = body?.jobType as CreationProductionJobType;
    const engine: CreationAIEngine =
      body?.engine === 'classic_director' ? 'classic_director' : 'creative_brain';

    const ownership = await verifyProjectOwnership(req, projectId);
    if (!ownership.authorized || !ownership.userId) {
      return NextResponse.json({ error: ownership.error }, { status: ownership.status });
    }

    if (jobType !== 'creative_analysis' && jobType !== 'video_production') {
      return NextResponse.json(
        { error: 'Invalid jobType. Expected "creative_analysis" or "video_production".' },
        { status: 400 }
      );
    }

    if (jobType === 'creative_analysis') {
      const briefText = String(body?.briefInput?.brief || '').trim();
      if (briefText.length < 5) {
        return NextResponse.json(
          { error: 'Please describe your video idea (at least 5 characters).' },
          { status: 400 }
        );
      }
      if (engine === 'creative_brain') {
        // Validate strict DeepSeek V4 Pro model policy up front for Creative Brain
        resolveCreativeBrainModel();
      }
    }

    const attachments: CreationChatAttachment[] = Array.isArray(body?.attachments)
      ? body.attachments
      : [];

    const plan = body?.plan || null;
    const classicPlan = body?.classicPlan || null;
    if (jobType === 'video_production') {
      if (engine === 'classic_director' && !classicPlan) {
        const existingBlocks = await readProjectBlocksRawSql(projectId);
        if (!existingBlocks?.aiMetadata?.classicDirectorPlan) {
          return NextResponse.json(
            { error: 'Missing storyboard draft to run classic director video production.' },
            { status: 400 }
          );
        }
      } else if (engine === 'creative_brain' && !plan) {
        const existingBlocks = await readProjectBlocksRawSql(projectId);
        if (!existingBlocks?.aiMetadata?.creativeProductionPlan) {
          return NextResponse.json(
            { error: 'Missing CreativeProductionPlan to run video production.' },
            { status: 400 }
          );
        }
      }
    }

    const steps = buildInitialJobSteps(jobType, {
      engine,
      hasAttachments: attachments.length > 0,
      plan,
      classicPlan,
      includeStockMedia: body?.includeStockMedia !== false,
      includeSfx: body?.includeSfx !== false,
      generateVoiceover: body?.generateVoiceover !== false,
    });

    const inputPayload = {
      engine,
      projectTitle: body?.projectTitle || undefined,
      uiLocale: body?.uiLocale === 'en' ? 'en' : 'ar',
      briefInput: body?.briefInput || undefined,
      isRevision: Boolean(body?.isRevision),
      forceRegenerate: Boolean(body?.forceRegenerate),
      previousPlan: body?.previousPlan || undefined,
      previousClassicPlan: body?.previousClassicPlan || undefined,
      revisionFeedback: typeof body?.revisionFeedback === 'string' ? body.revisionFeedback : undefined,
      attachments,
      plan,
      classicPlan,
      existingResolvedAssets: body?.existingResolvedAssets || undefined,
      includeStockMedia: body?.includeStockMedia !== false,
      includeSfx: body?.includeSfx !== false,
      generateVoiceover: body?.generateVoiceover !== false,
    };

    const { job, deduplicated } = await createOrGetIdempotentCreationJob({
      projectId,
      userId: ownership.userId,
      jobType,
      idempotencyKey: typeof body?.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
      steps,
      inputPayload,
      currentStepKey: steps[0]?.key || null,
    });

    if (!deduplicated) {
      // Immediately persist the user's message, active attachments, and activeJobId
      // in Voice_Studio.projects BEFORE returning so closing the tab immediately keeps all context.
      const existingBlocks = (await readProjectBlocksRawSql(projectId)) || {};
      const existingChat: CreationChatState = existingBlocks?.aiMetadata?.creationChat || {
        version: '1.0',
        stage: jobType === 'creative_analysis' ? 'analyzing' : 'producing',
        attachments: [],
        messages: [],
      };

      const incomingUserMsg: CreationChatMessage | undefined = body?.userMessage;
      const mergedMessages = [...(existingChat.messages || [])];
      if (incomingUserMsg && !mergedMessages.some((m) => m.id === incomingUserMsg.id)) {
        mergedMessages.push({
          ...incomingUserMsg,
          engine,
          jobId: job.id,
        });
      }

      const nextAttachments = attachments.length > 0 ? attachments : existingChat.attachments;
      const approvedId = plan?.planId || classicPlan?.planId;
      const updatedChat: CreationChatState = {
        ...existingChat,
        selectedEngine: engine,
        stage: jobType === 'creative_analysis' ? 'analyzing' : 'producing',
        activeJobId: job.id,
        lastJobId: job.id,
        activeBrief: body?.activeBrief || existingChat.activeBrief,
        draftBrief: undefined,
        attachments: jobType === 'creative_analysis' ? [] : nextAttachments,
        messages: mergedMessages,
        ...(jobType === 'video_production' && approvedId
          ? { approvedPlanId: approvedId, approvedAt: existingChat.approvedAt || new Date().toISOString() }
          : {}),
      };

      await mergeProjectAiMetadataAtomic(projectId, {
        activeCreationEngine: engine,
        creationChat: updatedChat,
        ...(body?.assetAnalyses ? { assetAnalyses: body.assetAnalyses } : {}),
      });

      CreationJobRunner.kickJob(job.id);
    }

    return NextResponse.json(
      { job, deduplicated },
      { status: deduplicated ? 200 : 202 }
    );
  } catch (err: any) {
    console.error('[API /creation-chat/jobs POST] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to enqueue background creation job' },
      { status: 500 }
    );
  }
}
