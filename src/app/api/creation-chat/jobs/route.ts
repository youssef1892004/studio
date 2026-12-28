import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import {
  buildInitialJobSteps,
} from '@/lib/creation-chat/job-steps';
import {
  createOrGetIdempotentCreationJob,
  findExistingActiveOrIdempotentCreationJob,
  listCreationJobsForProject,
  mergeProjectAiMetadataAtomic,
  readProjectBlocksRawSql,
} from '@/server/creation-chat/creation-jobs-db';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';
import { resolveCreativeBrainModel } from '@/server/ai/creative-brain/CreativeBrainService';
import {
  BillingServiceUnavailableError,
  calculateCreationJobRequiredCredits,
  InsufficientCreditsForJobError,
  reserveCreditsForNewCreationJob,
} from '@/server/credits/background-job-billing';
import { releaseCredits } from '@/server/credits/credits.service';
import type {
  CreationAIEngine,
  CreationChatAttachment,
  CreationChatMessage,
  CreationChatState,
  CreationProductionJobType,
  ProjectVoiceSettings,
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
    const allJobs = await listCreationJobsForProject(projectId);
    const jobs = allJobs.filter((j) => j.jobType !== 'studio_director_generation');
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
    const pipelineMode =
      body?.pipelineMode === 'progressive_live' ? 'progressive_live' : 'standard';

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

    const existingBlocksForValidation =
      jobType === 'video_production' ? await readProjectBlocksRawSql(projectId) : null;
    const effectivePlan =
      body?.plan || existingBlocksForValidation?.aiMetadata?.creativeProductionPlan || null;
    const effectiveClassicPlan =
      body?.classicPlan || existingBlocksForValidation?.aiMetadata?.classicDirectorPlan || null;

    if (jobType === 'video_production') {
      if (engine === 'classic_director' && !effectiveClassicPlan) {
        return NextResponse.json(
          { error: 'Missing storyboard draft to run classic director video production.' },
          { status: 400 }
        );
      } else if (engine === 'creative_brain' && !effectivePlan) {
        const briefText = String(body?.briefInput?.brief || '').trim();
        if (pipelineMode === 'progressive_live' && briefText.length >= 5) {
          // Validate strict Creative Brain model policy up front for live progressive sessions
          resolveCreativeBrainModel();
        } else {
          return NextResponse.json(
            { error: 'Missing CreativeProductionPlan to run video production.' },
            { status: 400 }
          );
        }
      }
    }

    const idempotencyKey =
      typeof body?.idempotencyKey === 'string' ? body.idempotencyKey : undefined;

    // Fast read-only deduplication check before reserving credits
    const existingActiveOrIdem = await findExistingActiveOrIdempotentCreationJob({
      projectId,
      jobType,
      idempotencyKey,
    });
    if (existingActiveOrIdem) {
      return NextResponse.json(
        { job: existingActiveOrIdem, deduplicated: true },
        { status: 200 }
      );
    }

    const steps = buildInitialJobSteps(jobType, {
      engine,
      hasAttachments: attachments.length > 0,
      plan: effectivePlan,
      classicPlan: effectiveClassicPlan,
      includeStockMedia: body?.includeStockMedia !== false,
      includeSfx: body?.includeSfx !== false,
      generateVoiceover: body?.generateVoiceover !== false,
    });

    const incomingVoiceSettings =
      body?.voiceSettings && typeof body.voiceSettings === 'object'
        ? (body.voiceSettings as ProjectVoiceSettings)
        : undefined;
    const effectiveVoiceSettings: ProjectVoiceSettings | undefined =
      incomingVoiceSettings ||
      (existingBlocksForValidation?.aiMetadata?.voiceSettings as ProjectVoiceSettings | undefined);

    const repairSceneIds = Array.isArray(body?.repairSceneIds) ? body.repairSceneIds : undefined;
    const generateVoiceover = body?.generateVoiceover !== false;

    // Phase 2: Calculate required credits using existing pricing rules & reserve BEFORE job insert/dispatch
    const candidateJobId = crypto.randomUUID();
    const creditBreakdown = calculateCreationJobRequiredCredits({
      jobType,
      engine,
      plan: effectivePlan,
      classicPlan: effectiveClassicPlan,
      generateVoiceover,
      repairSceneIds,
    });

    const billingRecord = await reserveCreditsForNewCreationJob({
      userId: ownership.userId,
      candidateJobId,
      jobType,
      breakdown: creditBreakdown,
    });

    let jobPersisted = false;
    try {
      const generationSessionId =
        typeof body?.generationSessionId === 'string' && body.generationSessionId.trim()
          ? body.generationSessionId.trim()
          : `gs_${candidateJobId.slice(0, 8)}`;

      const inputPayload = {
        engine,
        pipelineMode,
        generationSessionId,
        projectTitle: body?.projectTitle || undefined,
        uiLocale: body?.uiLocale === 'en' ? 'en' : 'ar',
        briefInput: body?.briefInput || undefined,
        isRevision: Boolean(body?.isRevision),
        forceRegenerate: Boolean(body?.forceRegenerate),
        previousPlan: body?.previousPlan || undefined,
        previousClassicPlan: body?.previousClassicPlan || undefined,
        revisionFeedback: typeof body?.revisionFeedback === 'string' ? body.revisionFeedback : undefined,
        attachments,
        plan: body?.plan || null,
        classicPlan: body?.classicPlan || null,
        existingResolvedAssets: body?.existingResolvedAssets || undefined,
        voiceSettings: effectiveVoiceSettings,
        requestedDurationSec:
          typeof body?.requestedDurationSec === 'number' ? body.requestedDurationSec : undefined,
        repairSceneIds,
        repairHintsByScene:
          body?.repairHintsByScene && typeof body.repairHintsByScene === 'object'
            ? body.repairHintsByScene
            : undefined,
        includeStockMedia: body?.includeStockMedia !== false,
        includeSfx: body?.includeSfx !== false,
        generateVoiceover,
        billing: billingRecord,
      };

      const { job, deduplicated } = await createOrGetIdempotentCreationJob({
        id: candidateJobId,
        projectId,
        userId: ownership.userId,
        jobType,
        idempotencyKey,
        steps,
        inputPayload,
        currentStepKey: steps[0]?.key || null,
      });

      if (deduplicated) {
        // Another concurrent request won the advisory lock; immediately release our provisional reservation
        await releaseCredits(billingRecord.reservationId, 'deduplicated_concurrent_enqueue');
        return NextResponse.json({ job, deduplicated: true }, { status: 200 });
      }

      jobPersisted = true;

      // Immediately persist the user's message, active attachments, and activeJobId
      // in Voice_Studio.projects BEFORE returning so closing the tab immediately keeps all context.
      try {
        const existingBlocks = existingBlocksForValidation || (await readProjectBlocksRawSql(projectId)) || {};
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
        const approvedId = effectivePlan?.planId || effectiveClassicPlan?.planId;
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
          ...(incomingVoiceSettings ? { voiceSettings: incomingVoiceSettings } : {}),
          ...(body?.assetAnalyses ? { assetAnalyses: body.assetAnalyses } : {}),
        });
      } catch (metaErr) {
        console.warn('[API /creation-chat/jobs POST] Non-fatal project chat metadata sync warning:', metaErr);
      }

      CreationJobRunner.kickJob(job.id);

      return NextResponse.json(
        { job, deduplicated: false },
        { status: 202 }
      );
    } catch (innerErr) {
      if (!jobPersisted) {
        await releaseCredits(billingRecord.reservationId, 'job_creation_failed');
      }
      throw innerErr;
    }
  } catch (err: any) {
    if (err instanceof InsufficientCreditsForJobError) {
      return NextResponse.json(
        {
          error: 'CREDITS_LIMIT_REACHED',
          code: 'CREDITS_LIMIT_REACHED',
          message: err.message,
          requiredCredits: err.requiredCredits,
          usage: err.walletStatus,
        },
        { status: 429 }
      );
    }
    if (err instanceof BillingServiceUnavailableError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          retryable: true,
        },
        { status: 503, headers: { 'Retry-After': '30' } }
      );
    }
    console.error('[API /creation-chat/jobs POST] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to enqueue background creation job' },
      { status: 500 }
    );
  }
}
